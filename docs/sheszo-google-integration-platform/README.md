# SHESZO — Google Integration Platform

Status: Source of truth v0.1 — 2026-12-26. Owner: SHESZO.

Repository inspection finding: current SHESZO app is a static single-file web app (`index.html`) deployed via GitHub/Vercel, with Firebase project `sheszo` bootstrapped client-side (Auth, Firestore `demoLeads`, guarded Analytics), an Integration Center UI with connector bottom sheets, and no server backend, credential vault, tool-calling engine, or MCP server yet. This package therefore defines technology-independent contracts plus a reference TypeScript implementation. It does not assume another application's Firebase configuration; SHESZO's own Firebase may be one adapter choice, not an architectural dependency.

## Documents
- [PROJECT_RULES.md](PROJECT_RULES.md)
- [PRODUCT_SPEC.md](PRODUCT_SPEC.md)
- [ARCHITECTURE.md](ARCHITECTURE.md)
- [OAUTH_DESIGN.md](OAUTH_DESIGN.md)
- [SECURITY_MODEL.md](SECURITY_MODEL.md)
- [TOOL_REGISTRY.md](TOOL_REGISTRY.md)
- [GOOGLE_TOOL_CATALOG.md](GOOGLE_TOOL_CATALOG.md)
- [MCP_SPEC.md](MCP_SPEC.md)
- [API_CONTRACT.md](API_CONTRACT.md)
- [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)
- [TEST_PLAN.md](TEST_PLAN.md)

Reference TypeScript contracts: [`contracts.ts`](contracts.ts).
