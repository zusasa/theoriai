# Test Plan

Status: Source of truth v0.1 — 2026-12-26. Owner: SHESZO.

Repository inspection finding: current SHESZO app is a static single-file web app (`index.html`) deployed via GitHub/Vercel, with Firebase project `sheszo` bootstrapped client-side (Auth, Firestore `demoLeads`, guarded Analytics), an Integration Center UI with connector bottom sheets, and no server backend, credential vault, tool-calling engine, or MCP server yet. This package therefore defines technology-independent contracts plus a reference TypeScript implementation. It does not assume another application's Firebase configuration; SHESZO's own Firebase may be one adapter choice, not an architectural dependency.

Unit: schema validation, policy decisions, scope mapping, result normalization, redaction.
Integration: OAuth callback/state/PKCE, token refresh/revoke, each Google adapter against sandbox/test account, MCP discovery/call/auth audience.
Security: tenant isolation, prompt-injection payloads in Gmail/Docs, approval bypass, replay/idempotency, token leakage scans, SSRF, rate-limit, revoked-client/connection mid-flight.
E2E: connect → enable tool → agent call → approval → result/citation → audit; external MCP same path; disconnect kills execution.
Production: load, provider quota/429 backoff, queue retry/dead-letter, backup/restore, KMS rotation, audit hash-chain verification, incident/kill-switch game day.
Release gate: no restricted scope ships before verification requirements and privacy/security review are satisfied.
