# Google OAuth Design

Status: Source of truth v0.1 — 2026-12-26. Owner: SHESZO.

Repository inspection finding: current SHESZO app is a static single-file web app (`index.html`) deployed via GitHub/Vercel, with Firebase project `sheszo` bootstrapped client-side (Auth, Firestore `demoLeads`, guarded Analytics), an Integration Center UI with connector bottom sheets, and no server backend, credential vault, tool-calling engine, or MCP server yet. This package therefore defines technology-independent contracts plus a reference TypeScript implementation. It does not assume another application's Firebase configuration; SHESZO's own Firebase may be one adapter choice, not an architectural dependency.

- Authorization Code flow with PKCE where applicable; server-side token exchange; state + nonce; exact redirect URI allowlist.
- Incremental authorization per service/scope bundle; `access_type=offline` only when background execution is consented; handle missing refresh token/re-consent.
- Access tokens short-lived, cached encrypted server-side; refresh tokens envelope-encrypted in vault, rotated/revoked on disconnect, password/security events, or scope downgrade.
- Connection states: pending, active, needs_reauth, revoked, error, disabled. Health check uses least-privilege identity/about call.
- Revoke at Google + delete vault material + disable tools + audit. Reconnect creates new connection version; never resurrect old tokens.
- Separate dev/staging/prod Google Cloud projects, consent screens, credentials, redirect URIs, test users.
- Scope bundles: identity; Gmail read; Gmail send/modify (separate); Calendar read; Calendar write; Drive metadata/read; Drive write; Docs; Sheets; Contacts read/write. Restricted/sensitive scopes gated behind verification checklist.
