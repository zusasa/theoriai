# Sheszo — Unified Technical Specification
Version 1.0 · 2026-12-27 · Source of truth with STRUCTURE.md

## 0. Product definition
Sheszo is a configurable, multi-business AI front-desk and business-automation platform with connector infrastructure underneath. Not a generic connector marketplace (marketplace is a later option).
Customer outcome: fewer missed inquiries, more qualified leads, more bookings, automatic follow-ups, human escalation. Promise: "Your business, answered around the clock." Jobs: Answer, Qualify, Book, Follow up, Escalate. Bilingual English/Spanish.
Surfaces: Landing page = marketing only (no infrastructure/profile/settings). App = customer dashboard + Agent Studio + profile/settings. Platform Admin = Sheszo operations. Developer portal = later.

## 0.1 Five engines (locked 2026-12-27)
Business Configuration Engine (what the agent may say; presets as data, versioned configs, per-location overrides) · Connector Engine (typed adapters + MCP where useful) · Agent Runtime (separate service; rules/language/intent/permissions) · Workflow Engine (Redis+BullMQ follow-ups/reminders/text-backs) · Multi-tenant Platform (isolation of business/location/employee/conversation/connection/permission). One configurable platform — not 35 apps, not a connector marketplace.
KEY RULE: agent never connects directly to Gmail/Stripe/Calendar/CRM; it requests an action from the backend Permission & Execution Engine, which checks authorization/approval, retrieves credentials securely, executes the connector, records the result.
Flow: channels (phone/SMS/web/WhatsApp/social/email) -> Channel Gateway (normalize) -> Agent Runtime -> Permission & Execution Engine -> calendar/CRM/email/payments.
Hierarchy: account -> businesses (organizations) -> locations -> agents/channels/workflows/connections. Standard config per business type + per-location overrides. Owner/admin all locations; staff/receptionist assigned locations only.
Stack reconciliation: adopted TS monorepo, Next.js, NestJS, Postgres, Redis+BullMQ, WebSockets, Zod, separate agent runtime, typed adapters+MCP, OpenTelemetry+error tracking, Stripe. Earlier locks retained over pasted plan: Firebase Auth (not Auth.js), Cloud SQL, Cloud Functions 2nd gen + Firebase, Firebase/GCS storage (not S3), Secret Manager/KMS. Prisma: LOCKED DECISION (Romello confirmed 2026-12-27) — keep raw SQL + RLS, no Prisma. pnpm/turbo scaffolded; npm remains verified toolchain until deliberate migration.

## 1. Architecture
TypeScript-first modular monolith + independently deployable execution workers. No microservices in V1.
- Web: Next.js + TypeScript + Tailwind (dashboard, Agent Studio, inbox, connectors, analytics, admin).
- API: Node.js + TypeScript (NestJS (locked 2026-12-27)), REST /v1, Zod validation, shared contracts package.
- Agent runtime: model-provider abstraction (no built-in model, no single-provider lock-in), tool-calling loop, guardrails, human escalation.
- Connector/execution engine: OAuth, APIs, webhooks, MCP client + MCP server (Streamable HTTP), permissions, approvals, rate limits, idempotency, audit. Isolated workers execute; gateway authorizes/routes; marketplace (later) only distributes definitions.
- Data: PostgreSQL primary (not Firestore), Redis (rate limits/cache/queues coordination), S3-compatible storage, BullMQ jobs.
- Security/infra: OAuth 2.1 + PKCE, KMS-backed secret encryption, Docker on Google Cloud (locked 2026-12-27), monitoring/error reporting, backups.
Monorepo: apps/web, apps/api, workers/{tool-executor,webhook,billing,maintenance}, packages/{database,contracts,agent-core,connectors,mcp-core,auth,permissions,billing,logging,ui}, infrastructure/, docs/.

## 2. Tenancy & identity
Organization = tenant (business). User can belong to multiple orgs; roles: owner, admin, staff, read-only; platform roles separate. Locations belong to org (multi-location shared config + per-location overrides).
Rules: every tenant record has organization_id; UUID PKs; FKs + indexes; PostgreSQL RLS second boundary; never trust frontend org id without membership check; API keys hashed; credentials KMS-encrypted; audit/billing immutable append-only.
Identity: Firebase Auth (locked 2026-12-27); Sheszo identity independent of connected provider identities.

## 3. Customer dashboard
Overview (today: inquiries, leads, bookings, escalations, response time) · Unified Inbox · Agent Studio · Connectors · Bookings · Automation · Analytics · Billing & plan · Workspace members · Profile · Settings (account, appearance, language EN/ES, notifications, agent defaults, privacy/security, billing, accessibility, help).
Onboarding: sign up -> business type preset -> configure agent -> connect software -> test conversation -> publish. Target 30-90 min after platform exists.

## 4. Agent Studio (Admin Studio)
35 business presets as data-driven configuration packs: greetings, services, offers, qualification questions, booking rules, follow-up sequences, escalation rules, hours, languages, tone. EN/ES side-by-side editing, variables, draft -> test -> approve -> publish, versioning, rollback, audit.
Guardrails customers cannot remove: recording/AI disclosure, opt-out handling, emergency escalation, AI honesty (never claim human when sincerely asked), human approval for refunds/discounts/unusual promises, never invent prices/availability/licensing/arrival times.
Rule: words/services/prices/hours/questions/offers/follow-up/escalation edits are configuration, never code. Code only for new channel/connector/capability.

## 5. Agent runtime
Channels: phone voice, SMS, WhatsApp, website chat, email, social DMs (permitted). Runtime flow: inbound event -> identify org/location/agent -> language detect EN/ES -> conversation state -> qualify -> tool calls via connector engine (permission + approval checks) -> book/follow-up/escalate -> record conversation, lead, booking, execution, usage.
Escalation: emergency, angry customer, low confidence, sensitive/financial, explicit human request -> human handoff with summary + transcript. Approval policies: always, above threshold, read-only auto, hours-only, per agent/user. Agent can never grant itself permissions.

## 6. Connector engine
Categories: Communication, Email, Social, Calendar, Booking, CRM, POS, Payments, Reviews, Documents, Automation.
Connect-once rule: connection belongs to org; reusable across authorized agents/locations with separate per-agent/per-location grants. Per-connection, per-tool authorization. Permission levels: Read, Write, Destructive, Financial.
Connector definition: provider, auth type (OAuth/API key/webhook), scopes, tools (name, description, input/output JSON schema, permission level, approval default), version. Published versions immutable; customers pin/approve upgrades; never silently change schema/permissions.
Execution: validate schema -> permission -> approval -> quota/rate limit -> isolated worker/adapter -> normalize result -> usage + audit. SSRF/DNS-rebinding/private-IP protection, outbound allowlists, timeouts, output limits, idempotency keys, no auto-retry of non-idempotent ops, signed webhooks + replay protection, developer vs customer credentials separated, no third-party JS in API process.
MCP: Sheszo consumes MCP servers as connectors and exposes authorized tools via MCP Streamable HTTP (initialize, tools/list, tools/call V1). tools/list returns ONLY tools granted to that connection. OAuth 2.1, audience/issuer validation, PKCE, token revocation, no tokens in URLs. Pin MCP SDK/protocol version + compatibility tests.
V1 connector priority: Google Calendar + Gmail first (prototype exists), then phone/SMS/WhatsApp, website chat, HubSpot, Stripe, Square/Calendly, Instagram/Facebook, Drive/Docs/Sheets, Zapier fallback.

## 7. Workflows / automation
Triggers (new inquiry, missed call, booking created/no-show, payment failed, review received, schedule) -> conditions -> actions (message, book, CRM update, payment link, review request, escalate, notify). Follow-up sequences with consent/opt-out, quiet hours, max attempts. Every run recorded with inputs, actions, outcome.

## 8. Data model (core tables)
Identity: users, organizations, organization_members, locations, invitations, api_keys.
Agents/config: business_presets, config_packs, agents, agent_configs (versioned), agent_channels.
Connectors: connector_definitions, connector_versions, connector_tools, connections (org-level, encrypted credentials), connection_grants (agent/location/tool/permission), approval_policies, approvals.
Operations: conversations, messages, leads, bookings, workflow_definitions, workflow_runs, escalations.
Execution/billing: tool_executions, execution_events, usage_events, usage_ledger (immutable), audit_logs, webhook_endpoints, webhook_deliveries, plans, subscriptions, invoices.
Later (marketplace): developer_profiles, listings, reviews, payouts, earnings.

## 9. API surface (/v1)
Auth/me; organizations + members + locations; agents + config versions + publish; presets; connectors catalog; connections + grants + permissions; conversations/inbox; leads; bookings; workflows; approvals; usage/analytics; billing (checkout/portal/invoices); webhooks inbound per provider; MCP endpoint separate host/path.

## 10. Billing & business model
30-day pilot -> Growth -> Multi-location. Pricing after scoping (locations/systems); later volume/agent capacity/premium workflows. No per-basic-connector charges initially. Usage ledger append-only; corrections are compensating entries. Stripe for subscriptions/payment links/deposits (owner setup).

## 11. Build order
Phase 1 Foundation: monorepo, Postgres schema/migrations, auth, orgs/locations, RBAC, API skeleton.
Phase 2 Business Configuration Engine / Agent Studio backend: BUILT 2026-12-27 (local, unpushed) — migration 0004 (business_presets seeded for 4 pilot verticals, agent_configs + agent_config_versions draft/published/archived, publish/rollback, per-location override configs, location_assignments), contracts, NestJS endpoints (presets, CRUD, draft update, versions, publish, rollback, deterministic EN/ES preview — no fake AI), RBAC + FORCE RLS, audit. Dashboard UI (Next.js) still to build on this API.
Phase 3 Connector Engine: BUILT 2026-12-27 (local, unpushed) — migration 0005 (connector_tools registry seeded: google_calendar.list_events/create_event, gmail.search_messages/send_message; connections with AES-256-GCM vault envelope; connection_grants per agent/location/tool with permission level + approval policy; execution_requests with per-org idempotency; approvals; immutable usage_ledger; oauth_states hashed/expiring/single-use), Permission & Execution Engine (validate -> grant -> level -> approval -> rate limit -> adapter outside txn -> usage+audit; idempotent replay; disconnect clears credential), Google Calendar/Gmail real HTTP adapters (token refresh, SSRF host allowlist, redirect refusal, header-injection-safe send), OAuth start/callback (state-hash RLS path; 503 until owner configures Google OAuth client). Verified: 17/17 unit tests, real-Postgres E2E 30/30 as non-owner role.
Phase 4 Channels + inbox + bookings: website chat, SMS/WhatsApp/phone, unified inbox, booking flow, escalation.
Phase 5 Automation + analytics + billing: follow-ups, workflows, dashboards, plans/metering.
Phase 6 Production readiness: security/tenant-isolation/load tests, backups/restore, monitoring, pilot onboarding.
First milestone: one business type end-to-end — inquiry answered EN/ES, qualified, booked on real calendar, lead saved to CRM, follow-up sent, escalation works, all recorded against correct org.

## 12. Acceptance gates
Cross-tenant access denied; tools/list shows only granted tools; revoke/uninstall blocks future calls; approval-required actions never execute without approval; quota exceeded rejected; version upgrade does not break existing installs; no plaintext secrets in DB/logs; billing aggregates reproducibly from ledger; backup restore tested.

## 13. Existing assets & owner-blocked inputs
Landing page (marketing, cleaned 2026-12-27), Firebase demo auth/leads, Functions gateway prototype, Google spec package = reference/prototype only.
Owner decisions: first pilot business type, domain, Stripe/pricing, legal/banking/tax, budget, pilot customers, outreach authority.

## 14. Locked platform: Firebase + Google Cloud (2026-12-27)
Romello decision: Firebase and Google Cloud. Mapping: Firebase Auth (identity), Firestore (realtime/app data, demo leads), Firebase Storage, Firebase Hosting/App Hosting or Vercel landing, Cloud Functions 2nd gen (NestJS API via firebase-functions onRequest; scheduled/queue functions for workflow/connector workers via Cloud Tasks/Pub/Sub; BullMQ only with Memorystore Redis), Cloud SQL for PostgreSQL (relational core: orgs, grants, bookings, billing ledger), Memorystore Redis, Cloud Tasks/Pub/Sub (jobs/webhooks), Cloud Storage, Secret Manager + Cloud KMS (credentials), Cloud Logging/Monitoring/Error Reporting. Platform API deploys as its own functions codebase alongside the prototype; no AWS.
Database core locked 2026-12-27: Firebase Auth + Cloud SQL PostgreSQL core, Firestore for realtime/app data.

Pilot verticals locked 2026-12-27, in order: 1) home service contractors, 2) lawyers, 3) yoga studios, 4) dental practices. Lawyers: intake/qualification/booking only, no legal advice. Dental: scheduling/reminders/intake, no diagnosis/treatment advice, escalate clinical questions.

## 15. Entity mapping (starter Prisma schema reconciled 2026-12-27)
Romello confirmed: keep raw SQL + RLS, no Prisma (locked). The starter schema's entities map onto the existing/Phase 3 tables; its own pre-production adds (composite tenant FKs, location memberships, FORCE RLS) already exist here.
- Exist: User=`users`, Organization=`organizations`, Member=`organization_members` (+`location_assignments`), BusinessPreset=`business_presets`, Agent=`agent_configs`, AgentVersion=`agent_config_versions`, AuditEvent=`audit_logs`.
- Phase 3 (built): Connection=`connections`, SecretReference=the AES-256-GCM envelope columns on `connections` (ciphertext/IV/tag/key version; plaintext never stored or returned), AgentGrant=`connection_grants`, ApprovalRequest=`approvals`, ToolExecution=`execution_requests`, UsageEvent=`usage_ledger` (immutable), plus `connector_tools` registry and `oauth_states`.
- Phase 4: ChannelEndpoint, Conversation, Message, Lead, Booking.
- Phase 5: Workflow, WorkflowRun, subscriptions/billing.
Organization vs Business: today `organizations` combines account + business. Before Phase 4 multi-business accounts, add an explicit `businesses` layer under organization (account -> businesses -> locations) via additive migration: create `businesses`, backfill one business per organization, add nullable `business_id` to locations/agent_configs/connections, backfill, then enforce NOT NULL + composite FKs + RLS; API keeps organization scoping until the cutover. Do not destabilize Phase 3 for this.
Roles: ours owner/admin/staff/read_only are kept (starter OWNER/ADMIN/MANAGER/STAFF). MANAGER is a future alias consideration (likely staff + location-scoped admin rights), not a rename.
