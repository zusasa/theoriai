# SHESZO — Structure (single source of truth)
Updated 2026-12-27. Direction corrected by Romello's business-model review.

## What Sheszo is
Configurable, multi-business AI front-desk and business-automation platform, with connector infrastructure underneath. NOT primarily a generic connector marketplace.
Customer buys the outcome: fewer missed inquiries, more qualified leads, more bookings, automatic follow-ups, human escalation — not API access.
Promise: "Your business, answered around the clock." Answer (calls/texts/chats/DMs) · Qualify · Book (real availability) · Follow up · Escalate. Bilingual English/Spanish.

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

## Technical foundation (from SaaS blueprint, kept)
Multi-tenant SaaS; TypeScript-first modular monolith + execution workers; Next.js web; Node API (NestJS); PostgreSQL primary (not Firestore); Redis; S3 storage; BullMQ; OAuth 2.1+PKCE; KMS secrets; Docker; Google Cloud. Tenant isolation (organization_id + RLS), hashed API keys, encrypted credentials, versioned tools, permission levels Read/Write/Destructive/Financial, approvals, immutable audit/usage ledger, isolated workers, SSRF protection, idempotency.
Firebase landing/demo + Functions gateway code = prototype/reference only; do not expand as platform backend.
Google Integration Platform = one connector family, not the product.

## Next step
One unified technical specification: customer dashboard, Agent/Admin Studio, connector engine, agent runtime, workflows, multi-tenant database — designed together from the start. Then build order: foundation/tenancy -> Agent Studio config -> connector engine (Google first) -> inbox/bookings -> automation/analytics -> billing -> production readiness.
First milestone: one business type configured end-to-end — inquiry answered EN/ES, qualified, booked on real calendar, lead saved to CRM, follow-up sent, escalation works, all recorded.

## Owner inputs still needed
First business type/niche for pilot, domain, Stripe/pricing approval, legal/banking/tax, budget, pilot customers, outreach authority.

Pilot verticals locked 2026-12-27, in order: 1) home service contractors, 2) lawyers, 3) yoga studios, 4) dental practices. Lawyers: intake/qualification/booking only, no legal advice. Dental: scheduling/reminders/intake, no diagnosis/treatment advice, escalate clinical questions.
