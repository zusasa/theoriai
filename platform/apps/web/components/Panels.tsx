"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";

function Denied({ error }: { error: string }) {
  const denied = /403|404|Forbidden|not found/i.test(error);
  return <p className="error" role="alert">{denied
    ? `Permission denied or not in your scope: ${error}` : error}</p>;
}
const copy = async (text: string, set: (v: string) => void) => {
  try { await navigator.clipboard.writeText(text); set("Copied."); }
  catch { set("Copy failed — select and copy manually."); }
};

/** Test Live Chat: isolated sandbox against draft or published config. */
export function TestLiveChat({ orgId, configId }: { orgId: string; configId?: string }) {
  const [source, setSource] = useState<"draft" | "published">("draft");
  const [messages, setMessages] = useState<{ from: string; text: string }[]>([]);
  const [input, setInput] = useState("");
  const [conversationId, setConversationId] = useState<string>();
  const [simulated, setSimulated] = useState<any>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  if (!orgId || !configId) return <section className="card"><h2>Test Live Chat</h2>
    <p className="muted">Load a business configuration first (organization + agent config required).</p></section>;
  async function send() {
    if (!input.trim()) return;
    const text = input; setInput(""); setError("");
    setMessages((m) => [...m, { from: "me", text }]);
    try {
      const r = await api<any>(`/organizations/${orgId}/agent-configs/${configId}/test-messages`, {
        method: "POST", body: JSON.stringify({ text, source, conversationId }),
      });
      setConversationId(r.conversation.id);
      if (r.reply) setMessages((m) => [...m, { from: "agent", text: r.reply }]);
      if (r.booking?.simulated || r.lead?.simulated) setSimulated({ lead: r.lead, booking: r.booking });
      if (r.escalated) setNotice("Simulated escalation — no real escalation was created.");
    } catch (e: any) { setError(e.message); }
  }
  async function promote() {
    if (!conversationId) return;
    try {
      const r = await api<any>(`/organizations/${orgId}/conversations/${conversationId}/promote-test`,
        { method: "POST", body: "{}" });
      setNotice(`Promoted: real lead ${r.lead.id}${r.booking ? ` + booking ${r.booking.id} (pending calendar)` : ""}.`);
      setSimulated(null);
    } catch (e: any) { setError(e.message); }
  }
  return <section className="card"><h2>Test Live Chat</h2>
    <p className="muted">Isolated sandbox: excluded from inbox and analytics; leads/bookings are
      simulated until you explicitly promote. Testing the <strong>{source}</strong> configuration.</p>
    <div className="row">
      <label className="row"><input type="radio" checked={source === "draft"}
        onChange={() => { setSource("draft"); setConversationId(undefined); setMessages([]); }} /> Draft</label>
      <label className="row"><input type="radio" checked={source === "published"}
        onChange={() => { setSource("published"); setConversationId(undefined); setMessages([]); }} /> Published</label>
      <button className="ghost" onClick={() => { setMessages([]); setConversationId(undefined); setSimulated(null); }}>New test</button>
    </div>
    <div style={{ minHeight: 180, margin: "14px 0" }}>
      {messages.length === 0 && <p className="muted">Send a message as a customer would.</p>}
      {messages.map((m, i) => <p key={i} style={{ textAlign: m.from === "me" ? "right" : "left" }}>
        <span style={{ display: "inline-block", padding: "8px 12px", borderRadius: 16,
          background: m.from === "me" ? "var(--accent)" : "var(--surface)",
          color: m.from === "me" ? "#fff" : "var(--text)", border: "1px solid var(--border)" }}>{m.text}</span></p>)}
    </div>
    <div className="row">
      <input style={{ flex: 1 }} value={input} onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") void send(); }} placeholder="Message / Mensaje" />
      <button className="primary" onClick={() => void send()}>Send</button>
    </div>
    {simulated && <div><p className="muted">Simulated lead/booking captured in sandbox only.</p>
      <button className="ghost" onClick={() => void promote()}>Promote to real lead/booking</button></div>}
    {notice && <p className="muted" role="status">{notice}</p>}
    {error && <Denied error={error} />}
  </section>;
}

/** Developer panel: installation record, embed snippet, shareable chat URL. */
export function DeveloperEmbed({ orgId }: { orgId: string }) {
  const [endpoints, setEndpoints] = useState<any[]>([]);
  const [install, setInstall] = useState<any>(null);
  const [verification, setVerification] = useState<any>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    if (!orgId) return;
    try { setEndpoints(await api(`/organizations/${orgId}/channel-endpoints`)); }
    catch (e: any) { setError(e.message); }
  }, [orgId]);
  useEffect(() => { void load(); }, [load]);
  if (!orgId) return <section className="card"><h2>Developer embed</h2>
    <p className="muted">Set the organization ID above first.</p></section>;
  async function ensure(endpointId: string) {
    setError("");
    try {
      setInstall(await api(`/organizations/${orgId}/channel-endpoints/${endpointId}/installation`,
        { method: "POST", body: "{}" }));
    } catch (e: any) { setError(e.message); }
  }
  return <section className="card"><h2>Developer embed</h2>
    <p className="muted">The public install ID is a routing identifier only — it cannot read
      internal data. The widget key stays hashed server-side.</p>
    {endpoints.length === 0 && <p className="muted">No channel endpoints yet — create a website widget endpoint via the API.</p>}
    <table><tbody>{endpoints.map((e) => <tr key={e.id}>
      <td>{e.name}</td><td>{e.channel}</td><td>{e.is_paused ? "paused" : e.is_active ? "active" : "inactive"}</td>
      <td><button className="ghost" onClick={() => void ensure(e.id)}>Embed / share link</button></td></tr>)}</tbody></table>
    {install && <div>
      <h3>Embed snippet</h3>
      <textarea readOnly rows={3} style={{ width: "100%" }} value={install.embedSnippet} />
      <div className="row">
        <button className="primary" onClick={() => void copy(install.embedSnippet, setNotice)}>Copy snippet</button>
        <button className="ghost" onClick={() => void copy(install.shareableChatUrl, setNotice)}>Copy shareable chat URL</button>
        <a href={install.shareableChatUrl} target="_blank" rel="noreferrer">Open chat link</a>
      </div>
      <p className="muted">{install.shareableChatUrl}</p>
      <button className="ghost" onClick={() => void (async () => {
        setError("");
        try { setVerification(await api(
          `/organizations/${orgId}/channel-endpoints/${install.channel_endpoint_id}/installation/verify`,
          { method: "POST", body: "{}" })); }
        catch (e: any) { setError(e.message); }
      })()}>Verify installation</button>
      {verification && <div><h3>Verification {verification.ok ? "passed ✓" : "has issues"}</h3>
        <table><tbody>{verification.checks.map((c: any) => <tr key={c.name}>
          <td>{c.ok ? "✓" : "✗"}</td><td>{c.name}</td><td className="muted">{c.detail}</td>
        </tr>)}</tbody></table></div>}
    </div>}
    {notice && <p className="muted" role="status">{notice}</p>}
    {error && <Denied error={error} />}
  </section>;
}

/** Users panel: inbox, customers/leads, employees/invitations/roles. */
export function UsersPanel({ orgId }: { orgId: string }) {
  const [view, setView] = useState<"inbox" | "leads" | "employees">("inbox");
  const [conversations, setConversations] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [leads, setLeads] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [invitations, setInvitations] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [reply, setReply] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("staff");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    if (!orgId) return;
    setError("");
    try {
      const [c, l, m, inv, loc] = await Promise.all([
        api<any[]>(`/organizations/${orgId}/conversations`),
        api<any[]>(`/organizations/${orgId}/leads`),
        api<any[]>(`/organizations/${orgId}/members`),
        api<any[]>(`/organizations/${orgId}/invitations`).catch(() => []),
        api<any[]>(`/organizations/${orgId}/locations`).catch(() => []),
      ]);
      setConversations(c); setLeads(l); setMembers(m); setInvitations(inv); setLocations(loc);
    } catch (e: any) { setError(e.message); }
  }, [orgId]);
  useEffect(() => { void load(); }, [load]);
  if (!orgId) return <section className="card"><h2>Users</h2>
    <p className="muted">Set the organization ID above first.</p></section>;
  const act = async (fn: () => Promise<any>, done: string) => {
    setError("");
    try { await fn(); setNotice(done); await load(); }
    catch (e: any) { setError(e.message); }
  };
  return <section className="card"><h2>Users</h2>
    <nav className="tabs">
      {(["inbox", "leads", "employees"] as const).map((v) =>
        <button key={v} className={view === v ? "active" : ""} onClick={() => setView(v)}>
          {v === "inbox" ? "Inbox" : v === "leads" ? "Customers / leads" : "Employees"}</button>)}
    </nav>
    {error && <Denied error={error} />}
    {notice && <p className="muted" role="status">{notice}</p>}

    {view === "inbox" && <div className="grid">
      <div>
        {conversations.length === 0 && <p className="muted">No conversations yet (test chats are excluded).</p>}
        {conversations.map((c) => <p key={c.id}>
          <button className="ghost" onClick={() => void act(async () =>
            setSelected(await api(`/organizations/${orgId}/conversations/${c.id}`)), "")}>
            {c.customer_name ?? c.customer_contact ?? c.external_id ?? "Customer"} · {c.channel} · {c.status}
          </button></p>)}
      </div>
      <div>
        {!selected && <p className="muted">Select a conversation.</p>}
        {selected && <>
          {(selected.messages ?? []).map((m: any) =>
            <p key={m.id}><strong>{m.sender}:</strong> {m.body}</p>)}
          <div className="row">
            <input style={{ flex: 1 }} value={reply} onChange={(e) => setReply(e.target.value)}
              placeholder="Reply as staff" />
            <button className="primary" onClick={() => void act(async () => {
              await api(`/organizations/${orgId}/conversations/${selected.id}/reply`,
                { method: "POST", body: JSON.stringify({ text: reply }) });
              setReply("");
              setSelected(await api(`/organizations/${orgId}/conversations/${selected.id}`));
            }, "Reply sent.")}>Reply</button>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <select value={selected.status} onChange={(e) => void act(() =>
              api(`/organizations/${orgId}/conversations/${selected.id}`,
                { method: "PATCH", body: JSON.stringify({ status: e.target.value }) }), "Status updated.")}>
              {["open", "escalated", "resolved", "closed"].map((s) => <option key={s}>{s}</option>)}
            </select>
            <select value={selected.assigned_user_id ?? ""} onChange={(e) => void act(() =>
              api(`/organizations/${orgId}/conversations/${selected.id}`,
                { method: "PATCH", body: JSON.stringify({ assignedUserId: e.target.value || null }) }), "Assignment updated.")}>
              <option value="">Unassigned</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.email ?? m.id} ({m.role})</option>)}
            </select>
          </div>
        </>}
      </div>
    </div>}

    {view === "leads" && (leads.length === 0
      ? <p className="muted">No customers/leads yet.</p>
      : <table><thead><tr><th>Name</th><th>Contact</th><th>Service</th><th>Status</th></tr></thead>
        <tbody>{leads.map((l) => <tr key={l.id}><td>{l.name ?? "—"}</td><td>{l.contact ?? "—"}</td>
          <td>{l.service_id ?? "—"}</td>
          <td><select value={l.status} onChange={(e) => void act(() =>
            api(`/organizations/${orgId}/leads/${l.id}`,
              { method: "PATCH", body: JSON.stringify({ status: e.target.value }) }), "Lead updated.")}>
            {["new", "qualified", "booked", "lost", "converted"].map((s) => <option key={s}>{s}</option>)}
          </select></td></tr>)}</tbody></table>)}

    {view === "employees" && <>
      <table><thead><tr><th>Member</th><th>Role</th><th>Locations</th></tr></thead>
        <tbody>{members.map((m) => <tr key={m.id}>
          <td>{m.email ?? m.id}</td>
          <td><select value={m.role} onChange={(e) => void act(() =>
            api(`/organizations/${orgId}/members/${m.id}`,
              { method: "PATCH", body: JSON.stringify({ role: e.target.value }) }), "Role updated.")}>
            {["owner", "admin", "staff", "read_only"].map((r) => <option key={r}>{r}</option>)}
          </select></td>
          <td>{locations.map((loc) => <label key={loc.id} className="row">
            <input type="checkbox" id={`assign-${m.id}-${loc.id}`} />{loc.name}</label>)}
            <button className="ghost" onClick={() => void act(() => {
              const ids = locations.filter((loc) =>
                (document.getElementById(`assign-${m.id}-${loc.id}`) as HTMLInputElement)?.checked)
                .map((loc) => loc.id);
              return api(`/organizations/${orgId}/members/${m.id}/locations`,
                { method: "PUT", body: JSON.stringify({ locationIds: ids }) });
            }, "Location assignments saved.")}>Save assignments</button></td>
        </tr>)}</tbody></table>
      <h3>Invite employee</h3>
      <div className="row">
        <input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="employee@example.com" />
        <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
          {["admin", "staff", "read_only"].map((r) => <option key={r}>{r}</option>)}
        </select>
        <button className="primary" onClick={() => void act(async () => {
          const inv = await api<any>(`/organizations/${orgId}/invitations`,
            { method: "POST", body: JSON.stringify({ email: inviteEmail, role: inviteRole }) });
          setNotice(inv.inviteToken ? `Invitation created. Share this token securely (shown once): ${inv.inviteToken}` : "Invitation created.");
          setInviteEmail("");
        }, "")}>Invite</button>
      </div>
      {invitations.length > 0 && <><h3>Pending invitations</h3>
        <table><tbody>{invitations.map((i: any) => <tr key={i.id}>
          <td>{i.email}</td><td>{i.role}</td><td>{i.accepted_at ? "accepted" : "pending"}</td>
          <td>{!i.accepted_at && <button className="ghost" onClick={() => void act(() =>
            api(`/organizations/${orgId}/invitations/${i.id}`, { method: "DELETE" }), "Invitation revoked.")}>
            Revoke</button>}</td></tr>)}</tbody></table></>}
    </>}
  </section>;
}
