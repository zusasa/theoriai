# Sheszo Platform — Phase 1 Foundation + Phase 2 Business Configuration Engine + Phase 3 Connector Engine
Locked stack: Firebase Auth + Firestore realtime + Cloud SQL PostgreSQL core + NestJS TypeScript modular monolith on Cloud Functions (2nd gen) on Google Cloud. Pilot verticals: home service contractors, lawyers, yoga studios, dental practices.
## Layout (TypeScript monorepo)
Five engines: Business Configuration · Connector · Agent Runtime · Workflow · Multi-tenant Platform. KEY RULE: the agent never connects directly to Gmail/Stripe/Calendar/CRM — it requests actions from the backend Permission & Execution Engine, which checks authorization/approval, retrieves credentials securely, executes, and records the result. Flow: channels -> Channel Gateway -> Agent Runtime -> Permission & Execution Engine -> calendar/CRM/email/payments.
- `apps/api` NestJS API with Firebase ID-token guard, tenant membership checks, RBAC (owner/admin/staff/read_only), location-assignment enforcement.
- `apps/web` Next.js Admin Studio (built: profile/words/services/rules/workflows/preview-publish, autosave+conflict). `apps/{agent-worker,workflow-worker,connector-worker,widget}` scaffolded with entry criteria (Cloud Functions queue/scheduled triggers; BullMQ only with Memorystore; Cloud Tasks serverless alternative; WebSockets realtime in dashboard).
- `packages/contracts` shared Zod schemas/types · `packages/database` Postgres migrations + RLS · `packages/{validation,connector-sdk,agent-core,workflow-core,business-presets,ui}` typed contracts/tokens.
- `infrastructure/{docker,migrations,deployment}` pointers to canonical locations. `workers/` legacy pointer to the worker apps.
- Tooling: `pnpm-workspace.yaml`/`turbo.json`/eslint/prettier scaffolded; verified commands below still use npm workspaces until a deliberate, tested pnpm migration. Prisma: LOCKED DECISION (Romello confirmed 2026-12-27) — keep raw SQL + RLS, no Prisma. Firebase Auth (not Auth.js), Cloud SQL, Cloud Functions 2nd gen + Firebase, Firebase/GCS storage (not S3), Secret Manager/KMS — earlier locks retained (see ../../STRUCTURE.md).
## Run locally
```bash
cp .env.example .env
docker compose up -d
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0001_foundation.sql
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0002_rls_enforcement.sql
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0003_invitation_accept.sql
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0004_agent_configuration.sql
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0005_connector_engine.sql
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0013_workflows_booking_idempotency.sql
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0012_audit_system_actor.sql
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0011_integration_catalog.sql
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0010_draft_revision.sql
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0009_config_immutability.sql
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0008_channels_inbox_bookings.sql
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0007_businesses_layer.sql
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0006_service_model.sql
npm install && npm run build && npm test
AUTH_DISABLED=true npm --workspace @sheszo/api start   # local dev auth bypass only
curl localhost:8080/v1/health && curl localhost:8080/v1/health/ready
```
## Deploy (Google Cloud Functions 2nd gen + Firebase)
```bash
gcloud builds submit --tag gcr.io/$GOOGLE_CLOUD_PROJECT/sheszo-api -f apps/api/Dockerfile .
gcloud run deploy sheszo-api --image gcr.io/$GOOGLE_CLOUD_PROJECT/sheszo-api --region us-east1 --set-env-vars NODE_ENV=production,FIREBASE_PROJECT_ID=sheszo --set-secrets DATABASE_URL=sheszo-database-url:latest
```
Cloud SQL: attach instance (`--add-cloudsql-instances`), secrets in Secret Manager, credentials via KMS in connector phase. Never set AUTH_DISABLED in production.
RLS: API `DATABASE_URL` must be a NON-OWNER login user granted role `sheszo_app` (migration 0002); run migrations as the owner via `MIGRATION_DATABASE_URL` (Cloud SQL Auth Proxy/job). Owner/superuser connections bypass the intended boundary — never use them for the API.
## Platform admins
`PLATFORM_ADMIN_EMAILS` allowlist (complete emails only, verified Firebase email claim required; `isPlatformAdmin`/`PlatformAdminGuard` in `apps/api/src/auth/platform-admin.ts`). Current: sheszo@gmail.com, zedzure@gmail.com, mcculloughkenya65@gmail.com.

## API
Phase 1: health/readiness, organizations, locations, members, invitations (create/list/revoke/accept with verified-email match), member roles (last-owner protected), platform-admin check `GET /v1/admin/me`. Config validated at startup; invalid config fails fast.
Phase 2 Business Configuration Engine:
- `GET /v1/business-presets`, `GET /v1/business-presets/:vertical` — seeded pilot presets (home_services, lawyers, yoga_studios, dental_practices) as data.
- `POST|GET /v1/organizations/:orgId/agent-configs`, `GET|PATCH|DELETE .../:configId` (admin writes; delete blocked once published history or overrides exist).
- `PUT .../:configId/draft`, `GET .../:configId/versions[/:versionId]`, `POST .../:configId/publish`, `POST .../:configId/rollback` {versionId}.
- `POST .../:configId/preview` {language: en|es, source: draft|published, answers} — deterministic render of greeting/disclosure/services/offers/qualification flow/escalation/closing from config; no model call.
- Create from preset (defaults to org vertical), full custom config, or per-location override (`baseConfigId` + `locationId` + partial `overrides` for greeting/services/hours/rules/etc.; effective document = base merged with overrides).
- `GET|PUT /v1/organizations/:orgId/members/:memberId/locations` — location assignments. Owner/admin see all locations; staff/read_only see only assigned locations (location list + location-specific agent configs enforced; business-wide config readable by all members).
Phase 3 Connector Engine (Permission & Execution Engine — agent requests, backend authorizes/executes/records):
- `GET /v1/connector-tools` catalog; `GET /v1/organizations/:orgId/tools?agentConfigId&locationId` only granted+enabled tools on connected accounts.
- Connections: `POST|GET /v1/organizations/:orgId/connections`, `GET|PATCH|DELETE .../:connectionId` (admin writes; secrets never returned, only `has_credentials`; disconnect clears the vaulted credential; delete blocked once execution history exists). Create with `refreshToken` (admin-supplied, vaulted) or via OAuth.
- OAuth: `POST .../connections/oauth/start` {accountLabel} -> authorizationUrl (state hashed, 10-min, single-use); callback `GET /v1/connectors/oauth/google/callback?code&state` exchanges code, vaults refresh token. Returns clear 503 until owner sets `GOOGLE_OAUTH_CLIENT_ID/SECRET/REDIRECT_URI`.
- Grants: `POST|GET .../connection-grants`, `PATCH|DELETE .../:grantId` (admin writes only — agent can never grant itself; per agent-config/location/tool, permission level read/write/destructive/financial, approval policy auto/always/never; destructive/financial always require approval).
- Execution: `POST .../executions` {connectionId, agentConfigId?, locationId?, toolName, input, idempotencyKey, reason?} (staff+; Zod-validated per tool; most-specific grant wins; per-connection rate limit; approval-required returns pending_approval + approval; idempotent replay returns original). `GET .../executions[/:id]`.
- Approvals: `GET .../approvals?status=pending`, `POST .../approvals/:id/decide` {decision, note?} (admin; admins cannot approve own requests, owner may; 24h expiry; approval runs the adapter and records result/usage/audit).
- Vault: AES-256-GCM envelope, AAD-bound to org+connection, key from `CREDENTIAL_ENCRYPTION_KEY` (required in production; Secret Manager + Cloud KMS wrapping in prod). Adapters: Google Calendar list/create + Gmail search/send, real HTTP with token refresh, SSRF host allowlist, redirect refusal; fail honestly (recorded failed execution) without real credentials/OAuth config — never fake provider data.
- Entity mapping vs starter Prisma schema: see spec §15 (raw SQL + RLS locked, no Prisma; businesses layer planned before Phase 4; roles owner/admin/staff/read_only kept, manager = future alias consideration).

## Phase 2-5 status (2026-12-27, local, unpushed)
- Business Configuration Engine: presets (4 pilots + authoring presets dental/salon/home-services/law-office), service model price/deposit/resource/bookingQuestions, draft/publish/rollback, published immutable (DB trigger), optimistic-concurrency revision (409 stale).
- Alias API: GET/PUT/POST /v1/businesses/:businessId/configuration[/draft|/preview|/publish], GET /v1/agents/:agentId/versions, POST /v1/agents/:agentId/rollback/:versionId.
- Connector framework: Connector/Connection/Tool/Permission distinct; registry (duplicate/unknown throw); Google Calendar+Gmail live code, UNKNOWN_TOOL, Zod-validated inputs and provider responses; integration catalog 22 entries (3 available, rest planned).
- Phase 4: businesses layer, channel endpoints (widget hashed key, webhook secret), deterministic rule-based runtime EN/ES, unified inbox + WebSocket realtime, leads, bookings (availability, reschedule/cancel, idempotency, pending_calendar until provider confirms — never claimed confirmed without it), escalations, analytics (real SQL metrics), workflows (trigger/delay/action, retry/cancel/history; missed-call text-back + reminders templates via API), embeddable widget.js.
- Deploy: Cloud Functions 2nd gen entrypoint apps/api/src/functions.ts (api onRequest + workflowTick schedule), firebase.json platform codebase beside prototype; deploy needs Romello Firebase access — not deployed. Local Docker dev unchanged.

## V1 / three-panel / onboarding / embed
See STRUCTURE.md section and docs/sheszo-platform/{THREE_PANEL_AUDIT,EMBED_CDN}.md.
E2E: `node scripts/v1-e2e.mjs` (embedded Postgres; 71 checks). Env: Twilio,
Stripe price ids, PUBLIC_BASE_URL, PUBLIC_WIDGET_URL in `.env.example`.
Firestore rules baseline in repo root (demoLeads only; not deployed).
Firebase Emulator/rules tests not run (no emulator dependency added);
rules are deny-by-default with validated demoLeads create + own-user profile.
