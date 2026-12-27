# @sheszo/agent-worker
Separate agent runtime service: Channel Gateway events -> rules/language/intent -> action requests to the Permission & Execution Engine. Never holds provider credentials.

Status: scaffold only — intentionally not implemented yet.
Entry criteria: Phase 2 config published for pilot business; Phase 3 execution engine available for tool actions; model provider chosen by owner.
Deploys as its own Cloud Run service/job; third-party execution never runs in the API process.
