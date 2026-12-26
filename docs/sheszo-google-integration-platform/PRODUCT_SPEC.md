# SHESZO Product Spec — Google Integration Platform

Status: Source of truth v0.1 — 2026-12-26. Owner: SHESZO.

Repository inspection finding: current SHESZO app is a static single-file web app (`index.html`) deployed via GitHub/Vercel, with Firebase project `sheszo` bootstrapped client-side (Auth, Firestore `demoLeads`, guarded Analytics), an Integration Center UI with connector bottom sheets, and no server backend, credential vault, tool-calling engine, or MCP server yet. This package therefore defines technology-independent contracts plus a reference TypeScript implementation. It does not assume another application's Firebase configuration; SHESZO's own Firebase may be one adapter choice, not an architectural dependency.

## Objective
SHESZO is a reusable integration platform: connect a user's Google account, register Gmail/Calendar/Drive/Docs/Sheets/Contacts as callable tools, let SHESZO agents execute them, and expose authorized tools to external MCP agents through the same gateway.

## Journeys
- Connect Google: choose account → incremental scope consent → connection health check → tool catalog shows enabled tools/scopes.
- Use in SHESZO: agent proposes tool call → policy check → approval card when required → execution → structured result with citations → audit entry.
- Expose via MCP: register external client → SHESZO OAuth → per-client tool allowlist → Streamable HTTP discovery/call → same approvals/audit.
- Manage: view scopes, last sync/execution, errors; pause tool; disconnect/revoke; reconnect; export audit.
- Admin: catalog, risk classes, approval policies, rate limits, kill switches, verification status.

## Surfaces
Integration Center (Google Workspace suite card + per-service cards/bottom sheets), Tool Catalog, Connections, Approvals inbox, MCP Clients, Audit log, Profile/Settings integration status.
