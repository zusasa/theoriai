# Sheszo — Three-Panel Audit (read-only, 2026-12-27)

Scope: Admin Studio (business configuration), Developer panel (embed/install),
Users panel (inbox/customers/employees). This audit changed nothing: no
deploy, no Firebase rules changes, no data deletion. Gaps found here are
implemented after the audit in the same change set (see §7 status).

## 1. Architecture

```mermaid
flowchart TB
  subgraph Clients
    Landing[Landing page<br/>marketing only, Vercel]
    Studio[Admin Studio<br/>Next.js apps/web]
    Widget[Website widget<br/>embed script]
    Customer[Customer<br/>chat / SMS]
    Staff[Staff / owner]
  end
  subgraph Firebase[Firebase + Google Cloud Functions 2nd gen]
    FAuth[Firebase Auth<br/>identity only]
    Func[Cloud Functions<br/>api + workflowTick<br/>NestJS entrypoint]
    FS[Firestore<br/>landing demoLeads only]
    FStore[Firebase Storage<br/>avatars/files, rules-gated]
  end
  subgraph Core[Sheszo core — Postgres is source of truth]
    API[NestJS API<br/>tenant checks + RLS context]
    Runtime[Agent runtime<br/>deterministic v1]
    Exec[Permission & Execution Engine<br/>grants, approvals, vault]
    PG[(Cloud SQL PostgreSQL<br/>FORCE RLS, composite tenant FKs)]
  end
  subgraph Providers
    Google[Google Calendar / Gmail]
    Twilio[Twilio SMS]
    Stripe[Stripe billing]
  end
  Landing --> FS
  Studio --> FAuth
  Studio --> Func
  Staff --> Studio
  Widget --> Func
  Customer --> Widget
  Customer --> Twilio
  Twilio -->|signed webhook| Func
  Stripe -->|signed webhook| Func
  Func --> API
  API --> Runtime
  API --> Exec
  API --> PG
  Runtime --> PG
  Exec --> Google
  Exec --> Twilio
  Exec --> Stripe
```

## 2. User / data flow

1. Owner signs in (Firebase Auth ID token; dev bypass local-only), creates
   organization → business → location. Membership + role checked in code,
   then transaction-local RLS context (`app.current_organization_id`,
   `app.membership_verified`) makes Postgres enforce the same boundary.
2. Admin Studio edits a **draft** agent config (preset as data); preview is
   deterministic; publish archives the prior version (immutable, DB
   trigger) and is the only thing that changes the live agent. Regulated
   verticals (lawyers/dental) additionally need platform-admin capability
   review approval before publish.
3. Customer inquiry arrives via widget (hashed public key), SMS (Twilio
   signature), or webhook secret → Channel Gateway normalizes →
   conversation/message rows → runtime answers from the **published**
   config (EN/ES), qualifies, creates lead, captures booking time,
   escalates sensitive topics. Pause switches (org/agent/channel) stop
   automated replies; channel-paused records only.
4. External actions never run from the agent: the Permission & Execution
   Engine validates input, checks grant + permission level + approval
   policy, decrypts the vaulted credential (AES-256-GCM, AAD-bound),
   executes the typed connector, records execution/usage/audit. A booking
   is `pending_calendar` until a calendar create execution succeeds, then
   `confirmed` + confirmation via transactional outbox.
5. Workflows (missed-inquiry text-back, reminders) run as workflow_runs;
   provider delivery goes through outbox_events (retry/dedupe), SMS
   opt-outs (STOP) enforced at send. Provider webhooks are
   signature-verified and replay-safe via provider_events.
6. Billing: Stripe Checkout (owner-set Price ids) → signed webhook →
   subscriptions state machine (trial/active/past_due/canceled).

## 3. Data map

**Postgres (core, RLS) — single source of truth for product data:**

| Area | Tables |
|---|---|
| Identity/tenancy | users (Firebase UID mirror), organizations, organization_members, businesses, locations, location_assignments, invitations, api_keys |
| Configuration | business_presets, agent_configs, agent_config_versions, org_capability_reviews |
| Connectors | connector_tools, integration_catalog, connections (vault envelope), connection_grants, oauth_states, execution_requests, approvals, usage_ledger |
| Channels/inbox | channel_endpoints, conversations, messages, leads, bookings, escalations |
| Automation/billing | workflows, workflow_runs, outbox_events, provider_events, sms_opt_outs, subscriptions |
| Audit | audit_logs (append-only grants) |

**Firebase roles — deliberately narrow, no duplicate collections:**

- **Firebase Auth**: identity provider only. Postgres `users` mirrors UID +
  email for FKs/roles; authorization lives in Postgres, never in claims
  alone (platform-admin allowlist additionally requires verified email).
- **Firestore**: landing-page `demoLeads` only (marketing form). No product
  data is duplicated into Firestore; realtime inbox is API WebSocket today
  (Firestore/Pub/Sub bridge is a scale-out option, not a second store).
- **Firebase Storage**: avatars/files, rules-gated; no product records.
- **Cloud Functions**: hosting for the NestJS API + scheduler tick. The
  older root `functions/` gateway is prototype/reference, not expanded.

## 4. Permissions / role matrix

Roles: `owner > admin > staff > read_only`, plus platform admin (allowlist
+ verified email) for capability review/monitoring only.

| Capability | Owner | Admin | Staff | Read-only | Platform admin |
|---|:-:|:-:|:-:|:-:|:-:|
| Org/business/location create | ✓ | ✓* | – | – | – |
| Members/invitations/roles | ✓ | ✓ | – | – | – |
| Agent config draft/publish/rollback | ✓ | ✓ | – | view | – |
| Connections/grants (agent can never self-grant) | ✓ | ✓ | – | view | – |
| Execute tools / approvals decide | ✓ | ✓ (not own) | execute | – | – |
| Inbox reply/assign/status | ✓ | ✓ | ✓ | view | – |
| Leads/bookings write | ✓ | ✓ | ✓ | view | – |
| Pause switches, opt-outs, billing checkout | ✓ | ✓ | – | view sub | – |
| Monitoring / analytics | ✓ | ✓ | analytics | analytics | per-org |
| Capability review decide | – | request | – | – | ✓ |
| Location scope | all | all | assigned only | assigned only | n/a |

*Admin org creation creates a new org where the creator is owner.
Location scoping: staff/read_only see only `location_assignments`
locations (conversations, leads, bookings, executions, configs);
business-wide config remains readable. Cross-tenant access returns 404.

Public surfaces: widget key (SHA-256 hashed, routing + rate limit only),
webhook secrets (hashed), Twilio/Stripe signatures. None of these is an
internal-data credential; RLS policies for public paths are bound to the
presented hash/signature-verified provider setting.

## 5. Bugs / missing / security findings

**Missing (this change set implements):**
1. Test Live Chat did not exist as an isolated surface — testing meant the
   real widget, polluting inbox/analytics and creating real leads/bookings.
2. Developer embed had a widget script + key but no installation record,
   no generated embed snippet/shareable chat URL endpoints, no copy UI.
3. Users panel UI absent: inbox/leads/employees APIs existed, Admin Studio
   had no screens for them (workflows tab was a stale placeholder).
4. Admin Studio required manually pasted business/org UUIDs (no picker).

**Security observations (no action taken in audit):**
- Dev auth bypass (`AUTH_DISABLED` + `x-dev-*`) is local-only and rejected
  in production config; keep it that way in deploy env.
- CORS is permissive (`origin: true`) for the cross-origin widget; key
  auth + rate limiting guard it, but per-endpoint allowed origins would
  tighten embed abuse. Recommended follow-up, not changed here.
- WebSocket inbox is single-instance; at Functions scale it needs a
  Firestore/Pub/Sub bridge (documented limitation, not a data duplicate).
- Google/Twilio/Stripe live calls remain owner-blocked on real
  credentials/prices; code fails honestly (503/recorded failure).
- Published-config immutability, draft/live separation, vault AAD binding,
  SSRF allowlists, and approval separation-of-duties verified in E2E.

## 6. Implementation plan (preserve working functionality)

1. Migration 0015 (additive only): `conversations.is_test`,
   `channel_installations`, exclude test rows by default in inbox/
   analytics/leads/bookings queries; test runtime sandboxes lead/booking/
   escalation/workflow side effects (recorded on the test conversation,
   promotable explicitly).
2. Test endpoint: authenticated, draft-or-published config, Admin Studio
   Test Live Chat tab.
3. Developer panel: installation record per endpoint, snippet + shareable
   URL endpoints (public id = routing only; hashed key stays server-side),
   copy buttons in Admin Studio.
4. Users panel UI: inbox list/detail/reply/assign/status, customers/leads,
   employees/invitations/roles/location assignments, permission-denied
   states from real API errors.
5. Verify: build, Jest, Postgres E2E (test isolation, embed flow,
   employee scoping). No deploy, no rules changes, no data deletion.

## 7. Status

Implemented after this audit in the same change set; see platform README
"Three-panel" section for endpoints and verification results.
