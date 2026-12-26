# MCP Specification

Status: Source of truth v0.1 — 2026-12-26. Owner: SHESZO.

Repository inspection finding: current SHESZO app is a static single-file web app (`index.html`) deployed via GitHub/Vercel, with Firebase project `sheszo` bootstrapped client-side (Auth, Firestore `demoLeads`, guarded Analytics), an Integration Center UI with connector bottom sheets, and no server backend, credential vault, tool-calling engine, or MCP server yet. This package therefore defines technology-independent contracts plus a reference TypeScript implementation. It does not assume another application's Firebase configuration; SHESZO's own Firebase may be one adapter choice, not an architectural dependency.

- Transport: Streamable HTTP. Discovery: tools/list filtered by client allowlist + user connection state; tools/call routes to Unified Gateway only.
- Auth: SHESZO-issued OAuth 2.1-style credentials, audience validation for MCP resource, per-client scopes/tool permissions, token expiry/rotation/revocation.
- Client registration: name, owner, redirect URIs, requested tools, risk acknowledgement, approval mode. No wildcard destructive tools.
- Human approval for sensitive actions can be synchronous (pending result) or async approval inbox with expiry.
- Errors use structured codes; never leak tokens, internal stack traces, or other tenants' data. Rate limits per client/user/tool.
- SHESZO as MCP client: approved external MCP servers register through same registry/policy/audit path; untrusted server output is taint-labeled.
