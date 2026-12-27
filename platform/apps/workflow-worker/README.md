# @sheszo/workflow-worker
BullMQ worker for follow-ups, reminders, missed-call text-backs, review requests (Redis-backed).

Status: scaffold only — intentionally not implemented yet.
Entry criteria: Phase 4 channels/inbox live; Memorystore Redis provisioned; consent/opt-out handling designed.
Deploys as its own Cloud Run service/job; third-party execution never runs in the API process.
