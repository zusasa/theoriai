# API Contract

Status: Source of truth v0.1 — 2026-12-26. Owner: SHESZO.

Repository inspection finding: current SHESZO app is a static single-file web app (`index.html`) deployed via GitHub/Vercel, with Firebase project `sheszo` bootstrapped client-side (Auth, Firestore `demoLeads`, guarded Analytics), an Integration Center UI with connector bottom sheets, and no server backend, credential vault, tool-calling engine, or MCP server yet. This package therefore defines technology-independent contracts plus a reference TypeScript implementation. It does not assume another application's Firebase configuration; SHESZO's own Firebase may be one adapter choice, not an architectural dependency.

Internal APIs (versioned `/v1`): connections (create OAuth start/callback, list, health, pause, revoke, reconnect), tools (catalog, enable/disable per connection), executions (create, get, cancel), approvals (list, approve, deny), mcp-clients (register, allowlist, revoke), audit (query/export), policies (get/update with admin role).
External: MCP Streamable HTTP endpoint; OAuth authorization/token endpoints; webhooks for approval/execution completion signed with HMAC + replay window.
All mutating calls require idempotency key. Errors: `{error:{code,message,retryable,executionId}}`. Pagination cursor-based. OpenAPI generated from contracts.
