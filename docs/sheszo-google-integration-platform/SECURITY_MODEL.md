# Security Model

Status: Source of truth v0.1 — 2026-12-26. Owner: SHESZO.

Repository inspection finding: current SHESZO app is a static single-file web app (`index.html`) deployed via GitHub/Vercel, with Firebase project `sheszo` bootstrapped client-side (Auth, Firestore `demoLeads`, guarded Analytics), an Integration Center UI with connector bottom sheets, and no server backend, credential vault, tool-calling engine, or MCP server yet. This package therefore defines technology-independent contracts plus a reference TypeScript implementation. It does not assume another application's Firebase configuration; SHESZO's own Firebase may be one adapter choice, not an architectural dependency.

Threats: token theft, prompt injection via email/docs, confused-deputy MCP clients, scope creep, data exfiltration, replay, SSRF in webhooks, approval fatigue, insider access.
Controls: least privilege; per-tool allowlists; audience-bound SHESZO OAuth for MCP; sender-constrained tokens where supported; schema validation; output redaction; content provenance/taint labels for Google-sourced text; approval cards showing exact recipient/action/diff; step-up auth for destructive actions; rate/spend limits; anomaly alerts; encrypted transport/at rest; KMS key rotation; secrets scanning; dependency pinning; audit immutability (append-only + hash chain); retention/deletion jobs; tenant isolation tests.
Google data rules: use only to provide user-facing features; no ads/model training on restricted data; human access only with consent/support policy; deletion on disconnect per retention schedule; verification/security assessment when scopes require it.
