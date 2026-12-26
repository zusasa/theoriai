# Database Schema (adapter contracts)

Status: Source of truth v0.1 — 2026-12-26. Owner: SHESZO.

Repository inspection finding: current SHESZO app is a static single-file web app (`index.html`) deployed via GitHub/Vercel, with Firebase project `sheszo` bootstrapped client-side (Auth, Firestore `demoLeads`, guarded Analytics), an Integration Center UI with connector bottom sheets, and no server backend, credential vault, tool-calling engine, or MCP server yet. This package therefore defines technology-independent contracts plus a reference TypeScript implementation. It does not assume another application's Firebase configuration; SHESZO's own Firebase may be one adapter choice, not an architectural dependency.

Entities: users, workspaces, memberships, connections (provider, google_subject_hash, scopes, state, vault_ref, version), credentials (vault only; metadata table holds key id/rotation), tools, tool_versions, connection_tools, mcp_clients, client_tool_grants, policies, approvals, executions, execution_events/audit (append-only, hash-chained), rate_limit_buckets, webhook_subscriptions, idempotency_keys.
Rules: tenant/workspace ID on every row; foreign keys + unique idempotency; indexes on actor/connection/tool/time; soft-delete only where audit allows; token material never in general DB. Adapter interface: transactional store, append-only audit store, cache/rate limiter, queue, vault/KMS, object storage.
