# Integration Center Runbook — Edison operates

Daily: connection health, failed executions, approval queue age, rate-limit/quota, revoked/needs-reauth connections, audit anomalies.
Weekly: tool usage by risk, approval rate, error codes, scope creep review, MCP client allowlists, kill-switch drill check.
Incidents: pause tool/connection/client first, preserve audit, notify Romello, rotate/revoke credentials if exposure suspected, postmortem in repo.
Changes: new tool requires registry entry (schema/scopes/risk/approval), adapter, tests, catalog UI, spec update. No direct provider calls outside gateway.
Owner approvals: new restricted scopes, production OAuth consent changes, destructive-tool policy exceptions, MCP client wildcard grants, spending/quota increases.
