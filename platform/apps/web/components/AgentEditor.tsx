"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";

/** Typed draft state (Romello's AgentEditor pattern, API-backed). */
export interface AgentDraft {
  businessName: string; agentName: string;
  greetingEn: string; greetingEs: string;
  featuredService: string; offer: string;
  tone: "professional" | "friendly" | "warm" | "concise";
}
type SaveState = "idle" | "saving" | "saved" | "error" | "conflict";

export function draftFromConfig(doc: any): AgentDraft {
  return {
    businessName: doc?.businessName ?? "", agentName: doc?.agentName ?? "",
    greetingEn: doc?.greeting?.en ?? "", greetingEs: doc?.greeting?.es ?? "",
    featuredService: doc?.services?.[0]?.name?.en ?? "",
    offer: doc?.offers?.[0]?.title?.en ?? "",
    tone: doc?.tone ?? "professional",
  };
}
export function applyDraft(doc: any, d: AgentDraft): any {
  const next = structuredClone(doc);
  next.businessName = d.businessName; next.agentName = d.agentName; next.tone = d.tone;
  next.greeting = { ...next.greeting, en: d.greetingEn, es: d.greetingEs };
  if (next.services?.[0]) next.services[0].name = { ...next.services[0].name, en: d.featuredService };
  if (next.offers?.[0]) next.offers[0].title = { ...next.offers[0].title, en: d.offer };
  return next;
}

export default function AgentEditor({ businessId, doc, revision, onSaved }: {
  businessId: string; doc: any; revision: number; onSaved: (doc: any, revision: number) => void;
}) {
  const [draft, setDraft] = useState<AgentDraft>(() => draftFromConfig(doc));
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState("");
  const rev = useRef(revision);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { setDraft(draftFromConfig(doc)); rev.current = revision; }, [doc, revision]);

  const save = useCallback(async (d: AgentDraft) => {
    setState("saving"); setError("");
    try {
      const nextDoc = applyDraft(doc, d);
      const res = await api<any>(`/businesses/${businessId}/configuration/draft`, {
        method: "PUT",
        body: JSON.stringify({ config: nextDoc, expectedRevision: rev.current }),
      });
      rev.current = res.version.revision;
      setState("saved"); onSaved(nextDoc, res.version.revision);
    } catch (e: any) {
      if (String(e.message).includes("changed by someone else")) setState("conflict");
      else setState("error");
      setError(e.message);
    }
  }, [businessId, doc, onSaved]);

  function update<K extends keyof AgentDraft>(key: K, value: AgentDraft[K]) {
    const next = { ...draft, [key]: value };
    setDraft(next); setState("idle");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(next), 1200); // autosave
  }
  const field = (label: string, key: keyof AgentDraft, placeholder: string) => (
    <label className="field"><span>{label}</span>
      <input value={draft[key] as string} placeholder={placeholder}
        onChange={(e) => update(key, e.target.value as never)} /></label>
  );
  return (
    <section className="card">
      <header className="card-head"><h2>Agent editor</h2>
        <span className={`save-state ${state}`} role="status">
          {state === "saving" ? "Saving draft…" : state === "saved" ? "Draft saved — live agent unchanged until publish"
            : state === "conflict" ? "Conflict: draft changed elsewhere — reload"
            : state === "error" ? "Save failed" : "Autosave on"}
        </span></header>
      {error && <p className="error">{error}</p>}
      <div className="grid">
        {field("Business name", "businessName", "e.g. Bright Dental")}
        {field("Agent name", "agentName", "e.g. Alex")}
        {field("Greeting (English)", "greetingEn", "Hello, thank you for contacting us…")}
        {field("Greeting (Spanish)", "greetingEs", "Hola, gracias por contactarnos…")}
        {field("Featured service", "featuredService", "e.g. New patient exam")}
        {field("Offer", "offer", "e.g. Free consultation")}
        <label className="field"><span>Tone</span>
          <select value={draft.tone} onChange={(e) => update("tone", e.target.value as AgentDraft["tone"])}>
            <option value="professional">Professional</option><option value="friendly">Friendly</option>
            <option value="warm">Warm</option><option value="concise">Direct</option>
          </select></label>
      </div>
      <button className="primary" disabled={state === "saving"} onClick={() => void save(draft)}>Save draft now</button>
    </section>
  );
}
