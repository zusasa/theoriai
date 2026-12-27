# @sheszo/connector-worker
Isolated execution workers: run connector adapters (typed SDK + MCP where useful) after Permission & Execution Engine authorization/approval; credentials injected from Secret Manager/KMS at execution time.

Status: scaffold only — intentionally not implemented yet.
Entry criteria: Google OAuth projects/secrets via secure handoff; connector definitions for Calendar/Gmail; SSRF/allowlist policy.
Deploys as its own Cloud Run service/job; third-party execution never runs in the API process.
