# SHESZO Project Rules

Status: Source of truth v0.1 — 2026-12-26. Owner: SHESZO.

Repository inspection finding: current SHESZO app is a static single-file web app (`index.html`) deployed via GitHub/Vercel, with Firebase project `sheszo` bootstrapped client-side (Auth, Firestore `demoLeads`, guarded Analytics), an Integration Center UI with connector bottom sheets, and no server backend, credential vault, tool-calling engine, or MCP server yet. This package therefore defines technology-independent contracts plus a reference TypeScript implementation. It does not assume another application's Firebase configuration; SHESZO's own Firebase may be one adapter choice, not an architectural dependency.

## Non-negotiables
1. One Unified Tool Execution Gateway serves internal agents and external MCP clients. No parallel Google integrations.
2. Google refresh tokens and client secrets never reach the browser, logs, prompts, analytics, or source control. Server-side encrypted vault only.
3. SHESZO identity is independent of Google identity. Authorization is per-user, per-connection, per-tool, per-client.
4. Every tool declares JSON Schema input/output, scopes, risk class, approval policy, idempotency, timeout, and rate limits before registration.
5. Sensitive/destructive/external-send actions require explicit human approval unless a written policy grants a narrow, revocable exception.
6. Immutable audit event for every discovery grant, approval, execution, denial, revocation, and token lifecycle event. Audit records contain metadata/hashes, not message bodies or secrets.
7. Incremental OAuth scopes: request the minimum scope at the moment a feature needs it.
8. Separate Google Cloud projects/credentials for development, staging, production. Production restricted scopes require Google verification planning before launch.
9. Adapters isolate database, hosting, queue, vault/KMS, and model providers from the tool engine.
10. Structured results only: status, data, citations/source IDs, warnings, error code, retryability, execution ID.
11. Kill switches per user, connection, tool, MCP client, and globally. Revocation takes effect at next execution check.
12. No tool may invent Google data, availability, recipients, or completion. Provider response or explicit failure only.
