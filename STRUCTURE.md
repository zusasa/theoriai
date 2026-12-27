# SHESZO — Structure (single source of truth)
Updated 2026-12-27. Direction corrected by Romello's business-model review.

## What Sheszo is
Configurable, multi-business AI front-desk and business-automation platform, with connector infrastructure underneath. NOT primarily a generic connector marketplace.
Customer buys the outcome: fewer missed inquiries, more qualified leads, more bookings, automatic follow-ups, human escalation — not API access.
Promise: "Your business, answered around the clock." Answer (calls/texts/chats/DMs) · Qualify · Book (real availability) · Follow up · Escalate. Bilingual English/Spanish.

## Five engines (locked 2026-12-27)
One configurable platform, not 35 separate applications, not a generic connector marketplace. Customer experiences one product; five engines work behind the scenes:
1. Business Configuration Engine — business type, what the agent may say (presets as data, services/offers/wording EN+ES/rules/guardrails/escalation, versioned draft/published, per-location overrides). Phase 2 built (migration 0004 + agent-config API + deterministic preview).
2. Connector Engine — securely connects calendars, CRMs, email, messaging, booking, payments (typed adapters + MCP where useful). Phase 3 built locally 2026-12-27 (migration 0005: connections/grants/tool registry/executions/approvals/usage ledger, AES-256-GCM vault, Permission & Execution Engine, Google Calendar/Gmail adapters + OAuth flow; live Google calls owner-blocked on OAuth client secrets).
3. Agent Runtime — receives inquiries, decides approved action (separate service). Phase 4 with channels.
4. Workflow Engine — follow-ups, reminders, missed-call text-backs, review requests (Redis + BullMQ). Phase 5.
5. Multi-tenant Platform — every business/location/employee/conversation/connection/permission separate (Phase 1 foundation, RLS).
KEY RULE: the agent NEVER connects directly to Gmail/Stripe/Calendar/CRM. The agent requests an action from the backend Permission & Execution Engine, which checks authorization/approval, retrieves credentials securely (Secret Manager/KMS), executes the connector, and records the result. Agent can never grant itself permissions.
Main flow: customer channels (phone/SMS/web chat/WhatsApp/social/email) -> Channel Gateway (normalizes) -> Agent Runtime (rules/language/intent/permissions) -> Permission & Execution Engine -> calendar/CRM/email/payments.
Database hierarchy: one account (user) owns 1+ businesses (organizations); each business has multiple locations; each location has agents/channels/workflows/connections. Reusable standard config per business type with per-location overrides (greeting/services/hours/rules). Owner/admin see all locations; staff/receptionist only assigned locations (location_assignments, enforced in API + RLS tenant boundary).
Build order discipline: data model + one complete journey first (home service contractors end-to-end); do not implement every connector/preset up front. 35 presets later as data.

## Product modules (customer-facing)
Agent Studio (configure business agents; 35 presets, editable greetings/services/offers/questions/rules/escalation, config packs) · Connectors (connect existing business software) · Unified Inbox (calls/texts/chats/DMs) · Automation (triggers/conditions/actions) · Bookings (scheduling/availability) · Analytics (leads/bookings/conversion).
Underneath: Integration & Execution Engine (OAuth, APIs, webhooks, MCP, permissions, secure credentials) -> external systems (Gmail, Shopify, HubSpot, Square, calendars, social).
Same engine for every business type; business differences are configuration/data, never rebuilds.

## Connector categories
Communication (phone/SMS/WhatsApp) · Email (Gmail/Outlook) · Social (Instagram/Facebook) · Calendar (Google/Outlook) · Booking (Calendly/Acuity/Square) · CRM (HubSpot/Salesforce/Zoho) · POS (Square/Clover) · Payments (Stripe/Square) · Reviews (Google) · Documents (Drive/Docs/Sheets/Notion) · Automation (Zapier etc.).
Rule: customer connects an account ONCE; connections reusable across authorized agents/locations with separate permissions.

## Two sides, separated
Customer product: connect accounts, configure agents/workflows, control permissions, see conversations/bookings/leads/analytics. Profile/Settings live here (app), never on landing page.
Developer/platform infrastructure: publish connectors, define tools/permissions, Sheszo review/publish, execution engine auth/security/logging. Connector marketplace is a LATER option, not V1 product.
Landing page = marketing only. No infrastructure, profile, or settings UI/copy.

## Business model
30-day pilot (prove on real inquiries) -> Growth (full front desk + integrations + automation) -> Multi-location (shared management, reusable configs). Pricing after scoping (locations/systems); later volume/agent capacity/premium workflows. Do not charge per basic connector at start; integrations included in subscription value.

## Technical foundation + stack reconciliation (2026-12-27)
Adopted from pasted stack plan: TypeScript monorepo (apps/{web,api,agent-worker,workflow-worker,connector-worker,widget}, packages/{database,contracts,validation,connector-sdk,agent-core,workflow-core,business-presets,ui}, infrastructure/{docker,migrations,deployment}); Next.js dashboard; NestJS API; PostgreSQL; Redis + BullMQ jobs; WebSockets realtime; Zod validation; separate agent runtime service; typed connector adapters + MCP where useful; OpenTelemetry + error tracking; Stripe billing.
RECONCILED — earlier Romello locks win over the pasted plan where they conflict (not silently overridden): Firebase Auth (NOT Auth.js); Cloud SQL PostgreSQL; Google Cloud Functions (2nd gen) + Firebase (Romello correction 2026-12-27; supersedes Cloud Run framing); Firebase Storage / Google Cloud Storage (NOT S3); Secret Manager + Cloud KMS for credentials. No AWS.
Prisma: LOCKED DECISION (Romello confirmed 2026-12-27) — keep raw SQL + RLS, no Prisma. Raw SQL migrations + RLS policies give exact tenant-isolation control (FORCE RLS, composite tenant FKs, location memberships, transaction-local settings, token-bound invitation/OAuth paths) that the starter Prisma schema itself listed as pre-production adds. Do not reintroduce an ORM without Romello reversing this lock.
Tooling: pnpm-workspace.yaml + turbo.json + eslint/prettier configs scaffolded; verified install/build/test still run on npm workspaces (api+contracts) until a deliberate pnpm migration is tested end-to-end — do not switch package managers silently. Shared strict TS (ES2022); new packages use NodeNext + noUncheckedIndexedAccess + exactOptionalPropertyTypes; existing API/contracts stay CommonJS until migrated with tests green.
Tenant isolation (organization_id + RLS), hashed API keys, encrypted credentials, versioned tools, permission levels Read/Write/Destructive/Financial, approvals, immutable audit/usage ledger, isolated workers, SSRF protection, idempotency.
Firebase landing/demo + Functions gateway code = prototype/reference only; do not expand as platform backend.
Google Integration Platform = one connector family, not the product.

## Status / next step
Phase 1 foundation pushed (commit 9de3912). Phase 2 Business Configuration Engine + Phase 3 Connector Engine built locally 2026-12-27 — pending Romello push approval. Next: Phase 4 channels/inbox/bookings for the contractors journey (explicit businesses layer under organization planned before Phase 4 multi-business accounts; see spec entity mapping).
First milestone: one business type configured end-to-end — inquiry answered EN/ES, qualified, booked on real calendar, lead saved to CRM, follow-up sent, escalation works, all recorded.

## Owner inputs still needed
Domain, Stripe/pricing approval, legal/banking/tax, budget, pilot customers, outreach authority.

Pilot verticals locked 2026-12-27, in order: 1) home service contractors, 2) lawyers, 3) yoga studios, 4) dental practices. Lawyers: intake/qualification/booking only, no legal advice. Dental: scheduling/reminders/intake, no diagnosis/treatment advice, escalate clinical questions.

## V1 completion + three-panel + onboarding + embed (local, not pushed/deployed)
- Migrations 0014 (pause/SMS/Stripe/outbox/provider-events/monitoring/regulated
  reviews), 0015 (test isolation + installations), 0016 (onboarding progress +
  business branding), 0017 (embed slug resolution).
- API modules: `v1/` (pause, Twilio webhook, Stripe billing, outbox,
  monitoring, capability reviews), `onboarding/` (server-side business
  creation), channels test-live-chat + developer embed + verify-installation.
- Admin Studio tabs: Test Live Chat, Developer embed (verify), Users,
  Onboarding (7 steps).
- Widget loader API-served `/v1/widget.js`, `data-business` slug routing;
  cdn.sheszo.app NOT deployed — owner DNS/hosting steps in
  `docs/sheszo-platform/EMBED_CDN.md`. Audit: `THREE_PANEL_AUDIT.md`.
- Roadmap: V1 working front desk (this), V2 phone/WhatsApp/social/CRM/
  payments expansion, V3 developer marketplace/enterprise. Implementation
  order step "Prisma" superseded: raw SQL + RLS kept (Romello confirmed).
- Verified: Jest 28/28, Next.js + API builds, Postgres E2E 71/71
  (`platform/scripts/v1-e2e.mjs`: Bright Dental, production list, three-panel,
  onboarding, embed). Live Google/Twilio/Stripe/Firebase steps owner-dependent.
