# Implementation Plan

Status: Source of truth v0.1 — 2026-12-26. Owner: SHESZO.

Repository inspection finding: current SHESZO app is a static single-file web app (`index.html`) deployed via GitHub/Vercel, with Firebase project `sheszo` bootstrapped client-side (Auth, Firestore `demoLeads`, guarded Analytics), an Integration Center UI with connector bottom sheets, and no server backend, credential vault, tool-calling engine, or MCP server yet. This package therefore defines technology-independent contracts plus a reference TypeScript implementation. It does not assume another application's Firebase configuration; SHESZO's own Firebase may be one adapter choice, not an architectural dependency.

Phase 0 Repository inspection (done for current static app; repeat before backend code): map app, auth, DB, tool engine, MCP.
Phase 1 Gateway core: contracts, registry, policy, approvals, audit, rate limiter, fake provider adapter, tests.
Phase 2 Google OAuth + vault + connection lifecycle; Calendar read + Gmail search first (minimum scopes).
Phase 3 Google tools by risk: reads → drafts/creates → send/share/delete with approvals.
Phase 4 MCP server (Streamable HTTP), SHESZO OAuth, per-client allowlists.
Phase 5 Integration Center/Tool Catalog/Approvals/Audit UI in SHESZO app; Profile/Settings status.
Phase 6 Verification, security review, load/chaos, staged rollout, kill-switch drills.
Phase 7 Provider plug-ins: Microsoft, Slack, Dropbox, Notion on same gateway.
Decision gates: backend/hosting/database/KMS selection; Google verification scope set; pricing/usage limits.
