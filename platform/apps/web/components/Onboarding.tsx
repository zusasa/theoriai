"use client";
import { useCallback, useEffect, useState } from "react";
import {
  api, DEV_AUTH, currentUserState, resendVerification, sendPasswordReset,
  signInWithEmail, signInWithGoogle, signUpWithEmail,
} from "../lib/api";
import { TestLiveChat } from "./Panels";

const STEPS = ["Account", "Business profile", "Chat configuration", "Installation",
  "Test live chat", "Invite employees", "Done"] as const;
const ROLE_MAP: Record<string, string> = {
  administrator: "admin", manager: "staff", support: "staff", viewer: "read_only",
};

/** 7-step real-user onboarding; progress persisted server-side, resumable. */
export default function Onboarding({ onDone }: { onDone: (orgId: string, businessId: string) => void }) {
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [account, setAccount] = useState<any>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [profile, setProfile] = useState({ businessName: "", website: "", industry: "home_services",
    email: "", phone: "", description: "", timezone: "America/New_York" });
  const [chat, setChat] = useState({ displayName: "Assistant", welcomeMessage: "Welcome! How can we help?",
    logoUrl: "", brandColor: "#0ea5e9", position: "bottom-right",
    greetingEn: "Hi! How can we help today?", greetingEs: "¡Hola! ¿Cómo podemos ayudarle hoy?",
    openHour: "09:00", closeHour: "17:00", humanAvailability: "Mon-Fri 9am-5pm" });
  const [bundle, setBundle] = useState<any>(null);
  const [invites, setInvites] = useState<{ email: string; role: string }[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("support");

  const resume = useCallback(async () => {
    setLoading(true);
    try {
      const state = await currentUserState().catch(() => null);
      setAccount(state);
      if (state || DEV_AUTH) {
        const r = await api<any>("/onboarding");
        if (r.progress) {
          setStep(Math.min(7, Math.max(1, r.progress.current_step)));
          const d = r.progress.data ?? {};
          if (d.step2) setProfile((p) => ({ ...p, ...d.step2 }));
          if (d.step3) setChat((c) => ({ ...c, ...d.step3 }));
          if (r.progress.organization_id) {
            const b = await api<any>("/onboarding/business", { method: "POST",
              body: JSON.stringify({ idempotencyKey: r.progress.idempotency_key ?? "resume-key-123",
                profile: { ...profile, ...d.step2 }, chatConfig: { ...chat, ...d.step3 } }) }).catch(() => null);
            if (b) setBundle(b);
          }
        }
      }
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { void resume(); }, [resume]);

  const saveStep = async (next: number, data: unknown) => {
    await api("/onboarding/step", { method: "PUT", body: JSON.stringify({ step: next, data }) });
    setStep(next);
  };
  const act = async (fn: () => Promise<void>) => {
    setError(""); setLoading(true);
    try { await fn(); } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  };
  const orgId = bundle?.organizationId ?? bundle?.organization?.id;
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setNotice("Copied."); }
    catch { setNotice("Copy failed — select and copy manually."); }
  };

  if (loading && step === 1 && !account) return <section className="card" aria-busy="true">
    <div className="skeleton" /><p className="muted">Loading your onboarding progress…</p></section>;

  return <section className="card">
    <h2>Get started with Sheszo</h2>
    <ol className="steps" aria-label="Onboarding progress">
      {STEPS.map((label, i) => <li key={label} className={step === i + 1 ? "active" : step > i + 1 ? "done" : ""}
        aria-current={step === i + 1 ? "step" : undefined}>{i + 1}. {label}</li>)}
    </ol>
    <div className="progress" role="progressbar" aria-valuenow={step} aria-valuemin={1} aria-valuemax={7}>
      <div style={{ width: `${(step / 7) * 100}%` }} /></div>
    {error && <p className="error" role="alert">{error} <button className="ghost" onClick={() => void resume()}>Retry</button></p>}
    {notice && <p className="muted" role="status">{notice}</p>}

    {step === 1 && <div>
      <h3>1. Your account</h3>
      {account ? <>
        <p>Signed in as <strong>{account.email}</strong> — email {account.emailVerified ? "verified ✓" : "not verified yet"}.</p>
        {!account.emailVerified && <div className="row">
          <button className="ghost" onClick={() => void act(async () => {
            await resendVerification(); setNotice("Verification email sent.");
          })}>Resend verification</button>
          <button className="ghost" onClick={() => void resume()}>I verified — refresh</button></div>}
        <button className="primary" disabled={!account.emailVerified && !DEV_AUTH}
          onClick={() => void act(async () => { await api("/onboarding/start", { method: "POST", body: "{}" }); await saveStep(2, {}); })}>
          Continue</button>
      </> : <>
        <div className="grid">
          <label className="field"><span>Email</span>
            <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="field"><span>Password</span>
            <span className="row"><input type={showPassword ? "text" : "password"} autoComplete="new-password"
              value={password} onChange={(e) => setPassword(e.target.value)} />
              <button type="button" className="ghost" aria-label="Toggle password visibility"
                onClick={() => setShowPassword(!showPassword)}>{showPassword ? "Hide" : "Show"}</button></span></label>
          <label className="field"><span>Confirm password</span>
            <input type={showPassword ? "text" : "password"} autoComplete="new-password"
              value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
        </div>
        <div className="row">
          <button className="primary" onClick={() => void act(async () => {
            if (password !== confirm) throw new Error("Passwords do not match");
            if (password.length < 8) throw new Error("Password must be at least 8 characters");
            await signUpWithEmail(email, password);
            setNotice("Account created — check your email to verify, then refresh.");
            await resume();
          })}>Create account</button>
          <button className="ghost" onClick={() => void act(async () => {
            await signInWithEmail(email, password); await resume();
          })}>Sign in</button>
          <button className="ghost" onClick={() => void act(async () => {
            await signInWithGoogle(); await resume();
          })}>Continue with Google</button>
          <button className="ghost" onClick={() => void act(async () => {
            if (!email) throw new Error("Enter your email first");
            await sendPasswordReset(email); setNotice("Password reset email sent.");
          })}>Forgot password</button>
        </div>
      </>}
    </div>}

    {step === 2 && <div><h3>2. Business profile</h3>
      <div className="grid">
        {([["businessName", "Business name"], ["website", "Website (optional)"],
           ["email", "Business email"], ["phone", "Phone (E.164, +1…)"]] as const).map(([k, label]) =>
          <label key={k} className="field"><span>{label}</span>
            <input value={(profile as any)[k]} onChange={(e) => setProfile({ ...profile, [k]: e.target.value })} /></label>)}
        <label className="field"><span>Industry</span>
          <select value={profile.industry} onChange={(e) => setProfile({ ...profile, industry: e.target.value })}>
            <option value="home_services">Home service contractors</option>
            <option value="lawyers">Lawyers</option>
            <option value="yoga_studios">Yoga studios</option>
            <option value="dental_practices">Dental practices</option>
            <option value="other">Other</option>
          </select></label>
        <label className="field"><span>Description</span>
          <textarea value={profile.description} onChange={(e) => setProfile({ ...profile, description: e.target.value })} /></label>
      </div>
      <button className="primary" onClick={() => void act(async () => saveStep(3, profile))}>Continue</button>
    </div>}

    {step === 3 && <div><h3>3. Chat configuration</h3>
      <div className="grid">
        <label className="field"><span>Display name</span>
          <input value={chat.displayName} onChange={(e) => setChat({ ...chat, displayName: e.target.value })} /></label>
        <label className="field"><span>Welcome message</span>
          <input value={chat.welcomeMessage} onChange={(e) => setChat({ ...chat, welcomeMessage: e.target.value })} /></label>
        <label className="field"><span>Logo URL (optional)</span>
          <input value={chat.logoUrl} onChange={(e) => setChat({ ...chat, logoUrl: e.target.value })} /></label>
        <label className="field"><span>Brand color</span>
          <input type="color" value={chat.brandColor} onChange={(e) => setChat({ ...chat, brandColor: e.target.value })} /></label>
        <label className="field"><span>Position</span>
          <select value={chat.position} onChange={(e) => setChat({ ...chat, position: e.target.value })}>
            <option value="bottom-right">Bottom right</option><option value="bottom-left">Bottom left</option>
          </select></label>
        <label className="field"><span>Greeting (English)</span>
          <input value={chat.greetingEn} onChange={(e) => setChat({ ...chat, greetingEn: e.target.value })} /></label>
        <label className="field"><span>Greeting (Spanish)</span>
          <input value={chat.greetingEs} onChange={(e) => setChat({ ...chat, greetingEs: e.target.value })} /></label>
        <label className="field"><span>Opens</span>
          <input type="time" value={chat.openHour} onChange={(e) => setChat({ ...chat, openHour: e.target.value })} /></label>
        <label className="field"><span>Closes</span>
          <input type="time" value={chat.closeHour} onChange={(e) => setChat({ ...chat, closeHour: e.target.value })} /></label>
        <label className="field"><span>Human availability</span>
          <input value={chat.humanAvailability} onChange={(e) => setChat({ ...chat, humanAvailability: e.target.value })} /></label>
      </div>
      <div className="card" style={{ borderColor: chat.brandColor }}>
        <strong>{chat.displayName}</strong><p>{chat.welcomeMessage}</p><p className="muted">{chat.greetingEn}</p>
      </div>
      <button className="primary" onClick={() => void act(async () => {
        const b = await api<any>("/onboarding/business", { method: "POST", body: JSON.stringify({
          idempotencyKey: `onboarding-${profile.businessName}-${profile.email}`,
          profile, chatConfig: chat }) });
        setBundle(b); await saveStep(4, chat);
      })}>Create my business</button>
    </div>}

    {step === 4 && <div><h3>4. Installation</h3>
      {!bundle?.installation ? <p className="muted">Finish step 3 to generate your embed snippet.</p> : <>
        <p>Add this snippet before <code>&lt;/body&gt;</code> on your website, or share the chat link.
          The public ID only routes chat traffic — it cannot access your data.</p>
        <textarea readOnly rows={3} style={{ width: "100%" }} value={bundle.installation.embedSnippet} />
        <div className="row">
          <button className="primary" onClick={() => void copy(bundle.installation.embedSnippet)}>Copy snippet</button>
          <button className="ghost" onClick={() => void copy(bundle.installation.shareableChatUrl)}>Copy shareable URL</button>
          <a href={bundle.installation.shareableChatUrl} target="_blank" rel="noreferrer">Preview chat</a>
          <span className="muted">Status: {bundle.installation.is_enabled ? "published" : "not published yet"}</span>
        </div>
        {!bundle.installation.is_enabled && <button className="ghost" onClick={() => void act(async () => {
          await api(`/organizations/${orgId}/channel-endpoints/${bundle.endpoint.id}/installation/publish`,
            { method: "POST", body: "{}" });
          setBundle({ ...bundle, installation: { ...bundle.installation, is_enabled: true } });
          setNotice("Installation published.");
        })}>Publish installation</button>}
      </>}
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" onClick={() => void act(async () => saveStep(5, {}))}>Continue</button>
      </div>
    </div>}

    {step === 5 && <div><h3>5. Test your agent</h3>
      <TestLiveChat orgId={orgId ?? ""} configId={bundle?.agentConfig?.id} />
      <button className="primary" onClick={() => void act(async () => saveStep(6, {}))}>Continue</button>
    </div>}

    {step === 6 && <div><h3>6. Invite employees (optional)</h3>
      <p className="muted">Invited employees get access only after accepting. Roles:
        Administrator → admin, Manager/Support → staff, Viewer → read-only.</p>
      <div className="row">
        <input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="employee@example.com" />
        <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
          {Object.keys(ROLE_MAP).map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <button className="ghost" onClick={() => void act(async () => {
          const inv = await api<any>(`/organizations/${orgId}/invitations`, { method: "POST",
            body: JSON.stringify({ email: inviteEmail, role: ROLE_MAP[inviteRole] }) });
          setInvites([...invites, { email: inviteEmail, role: inviteRole }]);
          setNotice(inv.inviteToken
            ? `Invite created for ${inviteEmail}. Share this token securely (shown once): ${inv.inviteToken}` : "Invite created.");
          setInviteEmail("");
        })}>Send invite</button>
      </div>
      {invites.map((i) => <p key={i.email} className="muted">{i.email} · {i.role} · pending acceptance</p>)}
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" onClick={() => void act(async () => saveStep(7, { invites }))}>Continue</button>
        <button className="ghost" onClick={() => void act(async () => saveStep(7, { skipped: true }))}>Skip for now</button>
      </div>
    </div>}

    {step === 7 && <div><h3>7. You&apos;re set up 🎉</h3>
      <p>Your front desk is configured. Publish your agent from Preview &amp; publish when ready,
        then manage conversations, configuration, and embed settings in the three panels.</p>
      <button className="primary" onClick={() => void act(async () => {
        await api("/onboarding/complete", { method: "POST", body: "{}" });
        onDone(orgId ?? "", bundle?.business?.id ?? "");
      })}>Go to dashboard</button>
    </div>}
  </section>;
}
