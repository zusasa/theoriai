# Tool Registry & Execution Contract

Status: Source of truth v0.1 — 2026-12-26. Owner: SHESZO.

Repository inspection finding: current SHESZO app is a static single-file web app (`index.html`) deployed via GitHub/Vercel, with Firebase project `sheszo` bootstrapped client-side (Auth, Firestore `demoLeads`, guarded Analytics), an Integration Center UI with connector bottom sheets, and no server backend, credential vault, tool-calling engine, or MCP server yet. This package therefore defines technology-independent contracts plus a reference TypeScript implementation. It does not assume another application's Firebase configuration; SHESZO's own Firebase may be one adapter choice, not an architectural dependency.

Tool definition: `id` (google.gmail.search), version, provider, service, title, description, inputSchema, outputSchema, requiredScopes, risk (read/write/send/destructive/admin), approvalPolicy, idempotent, timeoutMs, rateLimit, dataClasses, citationFields.
Execution request: executionId, actor (user/agent/mcp_client), connectionId, toolId+version, arguments, idempotencyKey, approvalId?, context provenance.
Gateway pipeline: authenticate → resolve connection → authorize user/client/tool/scope → validate schema → policy/approval → rate limit → mint/use access token server-side → execute provider adapter → normalize result/citations → audit → return.
Result: `{executionId,status,data,citations,warnings,error:{code,message,retryable},providerRequestId,startedAt,finishedAt}`.
Versioning: additive minor; breaking major; deprecated tools remain callable only within stated window.
