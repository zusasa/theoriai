"use client";
import { useCallback, useEffect, useState } from "react";
import AgentEditor from "../components/AgentEditor";
import { DeveloperEmbed, TestLiveChat, UsersPanel } from "../components/Panels";
import Onboarding from "../components/Onboarding";
import UserProfile from "../components/UserProfile";
import { api, DEV_AUTH, landingLink, signInWithGoogle, subscribeAuth } from "../lib/api";
import { decideRoute } from "../lib/routing";

const TABS = ["Business profile", "Words & scripts", "Services & offers", "Rules & approvals", "Workflows", "Preview & publish", "Test Live Chat", "Developer embed", "Users", "Onboarding"] as const;

export default function AdminStudio() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Words & scripts");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [businessId, setBusinessId] = useState("");
  const [orgId, setOrgId] = useState("");
  const [data, setData] = useState<any>(null);
  const [locations, setLocations] = useState<any[]>([]);
  const [versions, setVersions] = useState<any[]>([]);
  const [preview, setPreview] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [notice, setNotice] = useState("");
  const [personalHome, setPersonalHome] = useState(false);
  const [upgradePrompt, setUpgradePrompt] = useState("");

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => {
    const onUpgrade = (e: Event) => setUpgradePrompt((e as CustomEvent).detail as string);
    window.addEventListener("sheszo:upgrade-required", onUpgrade);
    return () => window.removeEventListener("sheszo:upgrade-required", onUpgrade);
  }, []);
  const startUpgrade = async () => {
    setUpgradePrompt("");
    await api("/onboarding/account-type", { method: "PUT",
      body: JSON.stringify({ accountType: "business" }) }).catch(() => null);
    setPersonalHome(false); setTab("Onboarding");
  };
  useEffect(() => {
    setBusinessId(localStorage.getItem("sheszo.businessId") ?? "");
    setOrgId(localStorage.getItem("sheszo.orgId") ?? "");
  }, []);

  // Post-auth gate: new/incomplete accounts go to onboarding automatically;
  // completed onboarding (or an existing organization) lands on the dashboard.
  useEffect(() => {
    let alive = true; let unsub = () => {};
    const route = async (user: any | null) => {
      const demoSession = !!localStorage.getItem("sheszo.demoSession");
      if (!user && !DEV_AUTH) {
        const d = decideRoute({ signedIn: false, emailVerified: false, demoSession });
        if (alive && d.view === "onboarding") setTab("Onboarding");
        return;
      }
      try {
        const r = await api<any>("/onboarding");
        const d = decideRoute({
          signedIn: true, devAuth: DEV_AUTH, demoSession,
          emailVerified: user?.emailVerified === true || r.emailVerified === true,
          progress: r.progress, organizationCount: r.organizations?.length ?? 0,
        });
        if (!alive) return;
        if (d.view === "onboarding") setTab("Onboarding");
        else if (d.view === "personal-home") setPersonalHome(true);
        else {
          if (r.progress?.organization_id) {
            setOrgId(r.progress.organization_id);
            localStorage.setItem("sheszo.orgId", r.progress.organization_id);
          }
          if (r.progress?.business_id) {
            setBusinessId(r.progress.business_id);
            localStorage.setItem("sheszo.businessId", r.progress.business_id);
          }
          setTab((t) => (t === "Onboarding" ? "Users" : t));
        }
      } catch { if (alive && !DEV_AUTH) setTab("Onboarding"); }
    };
    void subscribeAuth((user) => void route(user)).then((u) => { unsub = u; });
    return () => { alive = false; unsub(); };
  }, []);

  const load = useCallback(async () => {
    if (!businessId) return;
    setLoading(true); setError("");
    try {
      localStorage.setItem("sheszo.businessId", businessId);
      localStorage.setItem("sheszo.orgId", orgId);
      const res = await api<any>(`/businesses/${businessId}/configuration`);
      setData(res);
      if (orgId) setLocations(await api<any[]>(`/organizations/${orgId}/locations`).catch(() => []));
      if (res.configuration?.id) setVersions(await api<any[]>(`/agents/${res.configuration.id}/versions`).catch(() => []));
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, [businessId, orgId]);
  useEffect(() => { if (businessId) void load(); }, [load, businessId]);

  const cfg = data?.configuration;
  const doc = cfg?.draft;
  const revision = cfg?.draftVersion?.revision ?? 1;

  async function saveDoc(next: any) {
    const res = await api<any>(`/businesses/${businessId}/configuration/draft`, {
      method: "PUT", body: JSON.stringify({ config: next, expectedRevision: revision }),
    });
    setData({ ...data, configuration: { ...cfg, draft: next, draftVersion: res.version } });
    setNotice("Draft saved — live agent unchanged until publish.");
  }
  async function doPreview(language: string) {
    setError("");
    try { setPreview(await api(`/businesses/${businessId}/configuration/preview`, { method: "POST", body: JSON.stringify({ language, source: "draft" }) })); }
    catch (e: any) { setError(e.message); }
  }
  async function doPublish() {
    setConfirmPublish(false); setError("");
    try {
      await api(`/businesses/${businessId}/configuration/publish`, { method: "POST", body: "{}" });
      setNotice("Published — the live agent now uses this version.");
      await load();
    } catch (e: any) { setError(e.message); }
  }
  async function doRollback(versionId: string) {
    setError("");
    try {
      await api(`/agents/${cfg.id}/rollback/${versionId}`, { method: "POST", body: "{}" });
      setNotice("Rolled back to the selected version.");
      await load();
    } catch (e: any) { setError(e.message); }
  }

  return (
    <main className="shell">
      <div className="topbar">
        <div className="brand">Sheszo <span>Admin Studio</span></div>
        <div className="row">
          <button className="primary" onClick={() => setTab("Onboarding")}>Get started</button>
          {!DEV_AUTH && <button className="ghost" onClick={() => void signInWithGoogle()}>Sign in with Google</button>}
          <button className="ghost" onClick={() => setTheme(theme === "light" ? "dark" : "light")}>
            {theme === "light" ? "Night" : "Day"}
          </button>
          <UserProfile />
        </div>
      </div>
      <section className="card">
        <div className="grid">
          <label className="field"><span>Business ID</span>
            <input value={businessId} onChange={(e) => setBusinessId(e.target.value)} placeholder="Business UUID from the API" /></label>
          <label className="field"><span>Organization ID (for locations)</span>
            <input value={orgId} onChange={(e) => setOrgId(e.target.value)} placeholder="Organization UUID" /></label>
        </div>
        <button className="primary" disabled={loading || !businessId} onClick={() => void load()}>
          {loading ? "Loading…" : "Load configuration"}
        </button>
        {DEV_AUTH && <p className="muted">Dev auth mode (NEXT_PUBLIC_DEV_AUTH) — API must run with AUTH_DISABLED locally.</p>}
        {error && <p className="error">{error}</p>}
        {notice && <p className="muted" role="status">{notice}</p>}
      </section>

      <nav className="tabs">{TABS.map((t) => (
        <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{t}</button>
      ))}</nav>

      {!doc && !loading && <section className="card"><p className="muted">
        {data ? "This business has no agent configuration yet — create one via the API (preset or custom), then reload."
              : "Enter a business ID to load its real configuration from the API. No mock data is shown."}
      </p></section>}

      {doc && tab === "Business profile" && (
        <section className="card"><h2>Business profile</h2>
          <p><strong>{data.business?.name}</strong> · type: {data.business?.vertical} · status: {data.business?.status}</p>
          <h3>Locations</h3>
          {locations.length ? <table><tbody>{locations.map((l: any) => (
            <tr key={l.id}><td>{l.name}</td><td>{l.timezone}</td><td>{l.address ?? ""}</td></tr>))}</tbody></table>
            : <p className="muted">No locations loaded (set organization ID).</p>}
          <h3>Business hours (draft)</h3>
          <table><tbody>{(doc.businessHours ?? []).map((h: any) => (
            <tr key={h.day}><td>{h.day}</td><td>{h.closed ? "Closed" : `${h.open}–${h.close}`}</td></tr>))}</tbody></table>
        </section>
      )}

      {doc && tab === "Words & scripts" && (
        <>
          <AgentEditor businessId={businessId} doc={doc} revision={revision}
            onSaved={(next, rev) => setData({ ...data, configuration: { ...cfg, draft: next, draftVersion: { ...cfg.draftVersion, revision: rev } } })} />
          <section className="card"><h2>Qualification questions</h2>
            {(doc.qualificationQuestions ?? []).length
              ? <ol>{doc.qualificationQuestions.map((q: any) => <li key={q.id}>{q.prompt.en} <span className="muted">/ {q.prompt.es}</span></li>)}</ol>
              : <p className="muted">No questions configured.</p>}
            <p className="muted">Fallback EN: {doc.fallback?.en}<br />Fallback ES: {doc.fallback?.es}</p>
          </section>
        </>
      )}

      {doc && tab === "Services & offers" && (
        <section className="card"><h2>Services & offers</h2>
          <table><thead><tr><th>Service</th><th>Duration</th><th>Price</th><th>Deposit</th><th>Resource</th></tr></thead>
          <tbody>{(doc.services ?? []).map((s: any, i: number) => (
            <tr key={s.id}><td>{s.name.en}</td>
              <td><input type="number" style={{ width: 80 }} value={s.durationMinutes ?? ""}
                onChange={(e) => { const next = structuredClone(doc); next.services[i].durationMinutes = Number(e.target.value) || undefined; void saveDoc(next).catch((err) => setError(err.message)); }} /></td>
              <td>{s.price ? `${s.price.kind === "from" ? "from " : ""}$${(s.price.amountCents / 100).toFixed(2)}` : s.priceNote?.en ?? "—"}</td>
              <td>{s.deposit?.required ? (s.deposit.percent ? `${s.deposit.percent}%` : "Required") : "None"}</td>
              <td>{s.resourceSelection?.label?.en ?? "—"}</td></tr>))}</tbody></table>
          <h3>Offers</h3>
          {(doc.offers ?? []).length ? <ul>{doc.offers.map((o: any) => <li key={o.id}>{o.title.en} — {o.description.en}</li>)}</ul>
            : <p className="muted">No offers configured.</p>}
        </section>
      )}

      {doc && tab === "Rules & approvals" && (
        <section className="card"><h2>Rules & approvals</h2>
          <p>Booking: {doc.rules?.booking?.enabled ? "enabled" : "disabled"} · confirmation {doc.rules?.booking?.requireConfirmation ? "required" : "not required"}
            · lead time {doc.rules?.booking?.leadTimeHours}h · deposit collection {doc.rules?.booking?.collectDeposit ? "on" : "off"}</p>
          <p>Follow-up: max {doc.rules?.followUp?.maxAttempts} attempts · quiet {doc.rules?.followUp?.quietHoursStart}–{doc.rules?.followUp?.quietHoursEnd}</p>
          <h3>Escalation triggers</h3>
          <div className="row">{["emergency","explicit_human_request","angry_customer","low_confidence","sensitive_or_financial","clinical_or_legal_advice","complaint"].map((t) => (
            <label key={t} className="row"><input type="checkbox" checked={(doc.escalation?.triggers ?? []).includes(t)}
              onChange={(e) => { const next = structuredClone(doc);
                next.escalation.triggers = e.target.checked ? [...next.escalation.triggers, t] : next.escalation.triggers.filter((x: string) => x !== t);
                void saveDoc(next).catch((err) => setError(err.message)); }} />{t}</label>))}</div>
          <p className="muted">Tool permissions and approvals are managed per connection grant in the Connector Engine; the agent can never grant itself permissions.</p>
        </section>
      )}

      {tab === "Workflows" && (
        <section className="card"><h2>Workflows</h2>
          <p className="muted">Workflow engine is live via the API (missed-inquiry text-back, reminders,
          follow-ups with pause switches and outbox delivery). Definitions are managed through
          /organizations/:orgId/workflows; a visual builder is V2.</p>
        </section>
      )}

      {doc && tab === "Preview & publish" && (
        <section className="card"><h2>Preview & publish</h2>
          <p className="muted">Draft revision {revision}. Saving a draft never changes the live agent — only publish does.
            Published version: {cfg.publishedVersion?.version_number ?? "none"}.</p>
          <div className="row">
            <button className="ghost" onClick={() => void doPreview("en")}>Preview EN</button>
            <button className="ghost" onClick={() => void doPreview("es")}>Preview ES</button>
            <button className="primary" onClick={() => personalHome
              ? setUpgradePrompt("Publishing your agent is a business feature. Upgrade to go live — your draft is preserved.")
              : setConfirmPublish(true)}>Publish draft</button>
          </div>
          {preview && <div><h3>{preview.greeting}</h3><p className="muted">{preview.disclosure}</p>
            <ul>{(preview.services ?? []).map((s: any) => <li key={s.id}>{s.name}{s.price ? ` · ${s.price.display}` : ""}{s.durationMinutes ? ` · ${s.durationMinutes} min` : ""}</li>)}</ul>
            <p>Next question: {preview.nextQuestion?.prompt ?? "—"}</p></div>}
          <h3>Revision history</h3>
          {versions.length ? <table><tbody>{versions.map((v: any) => (
            <tr key={v.id}><td>v{v.version_number}</td><td>{v.status}</td><td>rev {v.revision}</td>
              <td>{v.status === "archived" && <button className="ghost" onClick={() => void doRollback(v.id)}>Roll back</button>}</td></tr>))}</tbody></table>
            : <p className="muted">No versions loaded.</p>}
        </section>
      )}

      {personalHome && ["Developer embed", "Users"].includes(tab) && (
        <section className="card"><h2>{tab} is a business feature</h2>
          <p className="muted">Browse and preview free on your personal account; go live with a business upgrade.</p>
          <button className="primary" onClick={() => void startUpgrade()}>Upgrade to business</button>
        </section>
      )}
      {tab === "Test Live Chat" && <TestLiveChat orgId={orgId} configId={cfg?.id} />}
      {tab === "Developer embed" && <DeveloperEmbed orgId={orgId} />}
      {tab === "Users" && <UsersPanel orgId={orgId} />}
      {personalHome && tab !== "Onboarding" && (
        <section className="card"><h2>Welcome to Sheszo</h2>
          <p className="muted">Your personal account is ready. Community and Blog are open,
            and your profile lives in the menu above.</p>
          <div className="row">
            <a className="primary" href={landingLink("community")}>Go to Community</a>
            <a className="ghost" href={landingLink("blog")}>Read the Blog</a>
            <button className="ghost" onClick={() => void (async () => {
              await api("/onboarding/account-type", { method: "PUT",
                body: JSON.stringify({ accountType: "business" }) }).catch(() => null);
              setPersonalHome(false); setTab("Onboarding");
            })()}>Upgrade to a business account</button>
          </div>
        </section>
      )}
      {tab === "Onboarding" && <Onboarding onDone={(o, b, type) => {
        if (o) { setOrgId(o); localStorage.setItem("sheszo.orgId", o); }
        if (b) { setBusinessId(b); localStorage.setItem("sheszo.businessId", b); }
        if (type === "personal") { setPersonalHome(true); setTab("Users"); }
        else setTab("Users");
      }} />}

      {upgradePrompt && (
        <div className="modal-backdrop"><div className="modal" role="dialog" aria-modal="true">
          <h2>Upgrade to a business account</h2>
          <p className="muted">{upgradePrompt}</p>
          <p className="muted">Personal includes profile, Community, Blog, Live Test Chat,
            Admin Studio drafts/preview, and browsing integrations. Business adds publishing,
            live installation, inbox, connectors, bookings, workflows, analytics, and team invites.
            Your account, profile, and drafts carry over.</p>
          <div className="row">
            <button className="primary" onClick={() => void startUpgrade()}>Upgrade now</button>
            <button className="ghost" onClick={() => setUpgradePrompt("")}>Not now</button>
          </div>
        </div></div>
      )}
      {confirmPublish && (
        <div className="modal-backdrop"><div className="modal" role="dialog" aria-modal="true">
          <h2>Publish this draft?</h2>
          <p className="muted">The live agent will immediately use draft revision {revision} for new conversations.
            The current published version is archived and can be rolled back.</p>
          <div className="row">
            <button className="primary" onClick={() => void doPublish()}>Publish</button>
            <button className="ghost" onClick={() => setConfirmPublish(false)}>Cancel</button>
          </div>
        </div></div>
      )}
    </main>
  );
}
