"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, DEV_AUTH, firebaseProfile, landingLink, signOutUser, uploadAvatar } from "../lib/api";

/** Demo session entry shown in the profile list. Clearly labeled, no privileges. */
export const DEMO_PROFILE = {
  displayName: "Kenya McCullough",
  email: "silzeypublishing101@gmail.com",
  sessionType: "demo session",
  role: "demo (no admin privileges)",
} as const;

type Profile = {
  displayName: string | null; email: string | null; avatarUrl?: string | null;
  emailVerified?: boolean; sessionType: string;
  memberships?: { organizationName: string; businessName: string | null; role: string }[];
};

const initials = (name?: string | null, email?: string | null) =>
  ((name ?? email ?? "?").trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join("") || "?").toUpperCase();

function Avatar({ profile, size = 40 }: { profile: Profile; size?: number }) {
  return profile.avatarUrl
    ? <img className="avatar" src={profile.avatarUrl} alt="" width={size} height={size} />
    : <span className="avatar avatar-initials" style={{ width: size, height: size }} aria-hidden="true">
        {initials(profile.displayName, profile.email)}</span>;
}

export default function UserProfile() {
  const [open, setOpen] = useState(false);
  const [real, setReal] = useState<Profile | null>(null);
  const [demoActive, setDemoActive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    setDemoActive(localStorage.getItem("sheszo.demoSession") === DEMO_PROFILE.email);
    try {
      const me = await api<Profile>("/me");
      setReal({ ...me, sessionType: DEV_AUTH ? "dev session" : "Firebase session" });
      setNameDraft(me.displayName ?? "");
    } catch {
      const fb = await firebaseProfile().catch(() => null);
      if (fb) { setReal({ displayName: fb.displayName, email: fb.email, avatarUrl: fb.photoURL, emailVerified: fb.emailVerified, sessionType: "Firebase session" }); setNameDraft(fb.displayName ?? ""); }
      else setError("Not signed in — sign in to load your profile, or use the demo session below.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const active: Profile = demoActive
    ? { displayName: DEMO_PROFILE.displayName, email: DEMO_PROFILE.email, sessionType: DEMO_PROFILE.sessionType }
    : real ?? { displayName: null, email: null, sessionType: "signed out" };
  const membership = real?.memberships?.[0];

  async function saveName() {
    setError(""); setNotice("");
    try {
      const updated = await api<Profile>("/me", { method: "PATCH", body: JSON.stringify({ displayName: nameDraft.trim() }) });
      setReal((r) => r ? { ...r, displayName: updated.displayName } : r);
      setNotice("Profile saved.");
    } catch (e: any) { setError(e.message); }
  }
  async function onPhoto(file: File | undefined) {
    if (!file) return;
    setError(""); setNotice("Uploading photo…");
    try {
      const url = await uploadAvatar(file);
      await api("/me", { method: "PATCH", body: JSON.stringify({ avatarUrl: url }) });
      setReal((r) => r ? { ...r, avatarUrl: url } : r);
      setNotice("Photo updated.");
    } catch (e: any) { setNotice(""); setError(e.message); }
  }
  async function logOut() {
    setSigningOut(true); setNotice("You've been signed out");
    await signOutUser();
    setDemoActive(false); setReal(null);
    // Toast, then loader, then Home (landing) — mirrors the landing pattern.
    setTimeout(() => { window.location.href = landingLink("home"); }, 900);
  }
  function useDemo() {
    localStorage.setItem("sheszo.demoSession", DEMO_PROFILE.email);
    setDemoActive(true); setNotice("Demo session active — no admin privileges.");
  }

  return (
    <div className="profile-wrap" ref={menuRef}>
      <button className="ghost profile-button" aria-haspopup="menu" aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <Avatar profile={active} size={32} />
        <span>{active.displayName ?? active.email ?? "Profile"}</span>
      </button>
      {open && (
        <div className="profile-menu card" role="menu" aria-label="User profile">
          {loading && <div className="skeleton" aria-label="Loading profile" />}
          {!loading && (
            <>
              <div className="profile-head">
                <Avatar profile={active} size={56} />
                <div>
                  <strong>{active.displayName ?? "Signed out"}</strong>
                  <div className="muted">{active.email ?? "—"} · {active.sessionType}</div>
                  {!demoActive && membership && (
                    <div className="muted">{membership.role} · {membership.businessName ?? membership.organizationName}</div>)}
                  {demoActive && <div className="muted">{DEMO_PROFILE.role}</div>}
                  {!demoActive && real && (
                    <div className="muted">{real.emailVerified ? "Email verified" : "Email not verified"}</div>)}
                </div>
              </div>

              <h3>Accounts</h3>
              <ul className="profile-list">
                {real && (
                  <li>
                    <Avatar profile={real} size={36} />
                    <span><strong>{real.displayName ?? real.email}</strong>
                      <span className="muted block">{real.email} · {real.sessionType}</span></span>
                    {!demoActive && <span className="badge">Active</span>}
                    {demoActive && <button className="ghost" onClick={() => { localStorage.removeItem("sheszo.demoSession"); setDemoActive(false); }}>Use</button>}
                  </li>)}
                <li>
                  <Avatar profile={{ displayName: DEMO_PROFILE.displayName, email: DEMO_PROFILE.email, sessionType: DEMO_PROFILE.sessionType }} size={36} />
                  <span><strong>{DEMO_PROFILE.displayName}</strong>
                    <span className="muted block">{DEMO_PROFILE.email} · {DEMO_PROFILE.sessionType}</span></span>
                  {demoActive ? <span className="badge">Active</span>
                    : <button className="ghost" onClick={useDemo}>Use demo</button>}
                </li>
              </ul>

              {!demoActive && real && (
                <div className="profile-edit">
                  <label className="field"><span>Display name</span>
                    <input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} maxLength={120} /></label>
                  <div className="row">
                    <button className="primary" disabled={!nameDraft.trim()} onClick={() => void saveName()}>Save profile</button>
                    <label className="ghost file-button">Upload photo
                      <input type="file" accept="image/*" hidden onChange={(e) => void onPhoto(e.target.files?.[0])} /></label>
                  </div>
                </div>)}

              <nav className="profile-actions" aria-label="Account actions">
                <a role="menuitem" href={landingLink("community")}>Go to Community</a>
                <a role="menuitem" href={landingLink("blog")}>Read the Blog</a>
                <button role="menuitem" className="profile-logout" disabled={signingOut} onClick={() => void logOut()}>
                  {signingOut ? "Signing out…" : "Log out"}</button>
                <p className="muted">Signing out clears this session and returns you to Home.</p>
              </nav>
              {error && <p className="error" role="alert">{error}</p>}
              {notice && <p className="muted" role="status">{notice}</p>}
            </>
          )}
        </div>
      )}
      {signingOut && (
        <div className="signout-overlay" role="status" aria-live="polite">
          <div className="loader" aria-hidden="true" /><p>You've been signed out</p>
        </div>)}
    </div>
  );
}
