-- V1 completion: SMS (Twilio), pause switches, Stripe billing, provider
-- webhook idempotency, transactional outbox, monitoring inputs, regulated
-- capability review. Raw SQL + FORCE RLS, same tenant contract as 0002-0013.

-- ---- pause switches (org / agent / channel / workflow) ----
ALTER TABLE organizations ADD COLUMN is_paused BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN paused_reason TEXT, ADD COLUMN paused_at TIMESTAMPTZ;
ALTER TABLE agent_configs ADD COLUMN is_paused BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN paused_reason TEXT, ADD COLUMN paused_at TIMESTAMPTZ;
ALTER TABLE channel_endpoints ADD COLUMN is_paused BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN paused_reason TEXT, ADD COLUMN paused_at TIMESTAMPTZ;
ALTER TABLE workflows ADD COLUMN is_paused BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN paused_reason TEXT, ADD COLUMN paused_at TIMESTAMPTZ;

-- ---- connection token lifecycle (expiry / refresh / revocation monitoring) ----
ALTER TABLE connections ADD COLUMN token_expires_at TIMESTAMPTZ,
  ADD COLUMN last_refresh_at TIMESTAMPTZ, ADD COLUMN revoked_at TIMESTAMPTZ;

-- ---- outbound message delivery tracking ----
ALTER TABLE messages ADD COLUMN delivery_status TEXT NOT NULL DEFAULT 'recorded'
    CHECK (delivery_status IN ('recorded','queued','sent','delivered','failed','opted_out')),
  ADD COLUMN provider_message_id TEXT, ADD COLUMN delivery_error TEXT;

-- ---- SMS opt-outs (STOP): marketing + automated texts must stop ----
CREATE TABLE sms_opt_outs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  phone_e164 TEXT NOT NULL CHECK (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  source TEXT NOT NULL DEFAULT 'sms_stop' CHECK (source IN ('sms_stop','manual','provider')),
  opted_out_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  opted_back_in_at TIMESTAMPTZ,
  UNIQUE (id, organization_id),
  UNIQUE (organization_id, phone_e164)
);

-- ---- provider webhook idempotency: replayed events are ignored ----
CREATE TABLE provider_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider ~ '^[a-z][a-z0-9_]*$'),
  external_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}',
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  UNIQUE (provider, external_event_id)
);
CREATE INDEX idx_provider_events_org ON provider_events(organization_id, received_at DESC);

-- ---- transactional outbox: DB/queue failure recovery ----
CREATE TABLE outbox_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}',
  dedupe_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','delivered','failed')),
  attempts INT NOT NULL DEFAULT 0, max_attempts INT NOT NULL DEFAULT 5,
  run_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT, delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  UNIQUE (organization_id, dedupe_key)
);
CREATE INDEX idx_outbox_due ON outbox_events(status, run_at);

-- ---- Stripe billing: pilot -> growth -> multi_location ----
CREATE TABLE subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  plan TEXT NOT NULL CHECK (plan IN ('pilot','growth','multi_location')),
  status TEXT NOT NULL DEFAULT 'trial'
    CHECK (status IN ('trial','active','past_due','canceled')),
  stripe_customer_id TEXT, stripe_subscription_id TEXT UNIQUE,
  stripe_price_id TEXT,
  trial_ends_at TIMESTAMPTZ, current_period_end TIMESTAMPTZ,
  canceled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id)
);
CREATE UNIQUE INDEX subscriptions_one_live_per_org ON subscriptions(organization_id)
  WHERE status IN ('trial','active','past_due');

-- ---- regulated categories: preset alone never enables sensitive capability ----
ALTER TABLE business_presets ADD COLUMN review_required BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN sensitive_capabilities TEXT[] NOT NULL DEFAULT '{}';
UPDATE business_presets SET review_required=true,
  sensitive_capabilities=ARRAY['legal_intake','booking'] WHERE vertical='lawyers';
UPDATE business_presets SET review_required=true,
  sensitive_capabilities=ARRAY['clinical_intake','booking'] WHERE vertical='dental_practices';

CREATE TABLE org_capability_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  vertical pilot_vertical NOT NULL,
  capability TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  requested_by UUID REFERENCES users(id),
  reviewed_by_email TEXT, review_note TEXT, reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  UNIQUE (organization_id, vertical, capability)
);

-- ---- Twilio SMS tool + catalog availability ----
INSERT INTO connector_tools(name,provider,display_name,description,permission_level,approval_default,input_schema,output_schema) VALUES
('twilio.send_sms','twilio','Send SMS','Send an SMS via the connected Twilio account. Opt-outs enforced before send.','write','auto',
 '{"type":"object","properties":{"to":{"type":"string","pattern":"^\\+[1-9][0-9]{6,14}$"},"body":{"type":"string","minLength":1,"maxLength":1600},"purpose":{"type":"string","enum":["transactional","marketing","follow_up"],"default":"transactional"}},"required":["to","body"],"additionalProperties":false}',
 '{"type":"object","properties":{"messageSid":{"type":"string"},"status":{"type":"string"}},"additionalProperties":true}')
ON CONFLICT (name) DO UPDATE SET provider=EXCLUDED.provider, display_name=EXCLUDED.display_name,
  description=EXCLUDED.description, permission_level=EXCLUDED.permission_level,
  approval_default=EXCLUDED.approval_default, input_schema=EXCLUDED.input_schema,
  output_schema=EXCLUDED.output_schema, updated_at=now();
UPDATE integration_catalog SET status='available' WHERE provider IN ('sms','stripe');

-- ---- RLS ----
DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['sms_opt_outs','outbox_events','subscriptions','org_capability_reviews'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I_all ON %I USING (
      organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
      AND current_setting('app.membership_verified',true)='true')
      WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
      AND current_setting('app.membership_verified',true)='true')$p$, t, t);
  END LOOP;
END $$;
-- Provider webhooks: signature is verified in code BEFORE the handler sets
-- app.webhook_provider; that setting then binds the unauthenticated path to
-- exactly one provider's events/subscription transitions (same hash-bound
-- pattern as OAuth state / widget key). Tenant members keep normal access.
ALTER TABLE provider_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_events FORCE ROW LEVEL SECURITY;
CREATE POLICY provider_events_tenant ON provider_events USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true')
  WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');
CREATE POLICY provider_events_webhook ON provider_events USING (
  provider = nullif(current_setting('app.webhook_provider',true),''))
  WITH CHECK (provider = nullif(current_setting('app.webhook_provider',true),''));
CREATE POLICY subscriptions_webhook ON subscriptions USING (
  nullif(current_setting('app.webhook_provider',true),'') = 'stripe')
  WITH CHECK (nullif(current_setting('app.webhook_provider',true),'') = 'stripe');

GRANT SELECT,INSERT,UPDATE,DELETE ON sms_opt_outs, outbox_events, subscriptions,
  org_capability_reviews, provider_events TO sheszo_app;

-- Admin review queue + SMS endpoint lookup paths (guard/setting-bound).
CREATE POLICY org_capability_reviews_admin ON org_capability_reviews USING (
  current_setting('app.platform_admin',true)='true')
  WITH CHECK (current_setting('app.platform_admin',true)='true');
CREATE POLICY endpoints_sms_select ON channel_endpoints FOR SELECT USING (
  is_active AND channel='sms' AND external_ref IS NOT NULL
  AND external_ref = nullif(current_setting('app.sms_to',true),''));
ALTER TABLE workflows DROP CONSTRAINT workflows_trigger_check;
ALTER TABLE workflows ADD CONSTRAINT workflows_trigger_check CHECK (
  trigger IN ('missed_call','missed_inquiry','appointment_reminder','lead_qualified','booking_created','manual'));
