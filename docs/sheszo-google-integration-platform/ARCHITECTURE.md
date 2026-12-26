# SHESZO Architecture

Status: Source of truth v0.1 — 2026-12-26. Owner: SHESZO.

Repository inspection finding: current SHESZO app is a static single-file web app (`index.html`) deployed via GitHub/Vercel, with Firebase project `sheszo` bootstrapped client-side (Auth, Firestore `demoLeads`, guarded Analytics), an Integration Center UI with connector bottom sheets, and no server backend, credential vault, tool-calling engine, or MCP server yet. This package therefore defines technology-independent contracts plus a reference TypeScript implementation. It does not assume another application's Firebase configuration; SHESZO's own Firebase may be one adapter choice, not an architectural dependency.

```text
SHESZO app / agents          External MCP agents
        \                         /
   Native registry          MCP server (Streamable HTTP)
              \             /
        Unified Tool Execution Gateway
 Identity · Authorization · Validation · Approval · Rate limit · Audit
              |
 Google OAuth · Credential Vault · Tool Registry · Policy Engine
              |
 Gmail · Calendar · Drive · Docs · Sheets · Contacts (official APIs)
              |
 Structured Tool Results (JSON, status, errors, citations)
```
## Components
API service; OAuth service; vault adapter (KMS envelope encryption); registry; policy engine; approval service; executor workers; audit store; rate limiter; MCP server; web app. Queue for long/retriable jobs. Idempotency keys on writes. Correlation/execution IDs end-to-end. Regional/data-residency adapter hooks. Future providers (Microsoft, Slack, Dropbox, Notion) register tools into same gateway.
