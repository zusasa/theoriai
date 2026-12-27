-- Phase 4: channels, unified inbox, leads, bookings, escalations.
-- Channel Gateway normalizes inbound -> conversation/message; deterministic
-- rule-based runtime v1 (no model) drives qualification/booking/escalation.
CREATE TYPE channel_kind AS ENUM ('website_widget','sms','whatsapp','phone','email','social');
CREATE TYPE conversation_status AS ENUM ('open','escalated','resolved','closed');
CREATE TYPE lead_status AS ENUM ('new','qualified','booked','lost','converted');
CREATE TYPE booking_status AS ENUM ('requested','pending_calendar','confirmed','cancelled','completed','no_show');

CREATE TABLE channel_endpoints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  business_id UUID NOT NULL,
  location_id UUID,
  agent_config_id UUID,
  channel channel_kind NOT NULL,
  name TEXT NOT NULL,
  external_ref TEXT, -- phone number / page id / email address
  public_key_hash TEXT UNIQUE,   -- website widget key, SHA-256 only
  webhook_secret_hash TEXT,      -- inbound webhook secret, SHA-256 only
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  FOREIGN KEY (business_id,organization_id) REFERENCES businesses(id,organization_id) ON DELETE CASCADE,
  FOREIGN KEY (location_id,organization_id) REFERENCES locations(id,organization_id) ON DELETE SET NULL,
  FOREIGN KEY (agent_config_id,organization_id) REFERENCES agent_configs(id,organization_id) ON DELETE SET NULL
);
CREATE INDEX idx_endpoints_org ON channel_endpoints(organization_id, channel);

CREATE TABLE conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  business_id UUID NOT NULL, location_id UUID, agent_config_id UUID,
  channel_endpoint_id UUID, channel channel_kind NOT NULL,
  external_id TEXT, customer_name TEXT, customer_contact TEXT,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en','es')),
  status conversation_status NOT NULL DEFAULT 'open',
  assigned_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  state JSONB NOT NULL DEFAULT '{}', -- runtime flow state (step/answers/service)
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  FOREIGN KEY (business_id,organization_id) REFERENCES businesses(id,organization_id) ON DELETE CASCADE,
  FOREIGN KEY (location_id,organization_id) REFERENCES locations(id,organization_id) ON DELETE SET NULL,
  FOREIGN KEY (agent_config_id,organization_id) REFERENCES agent_configs(id,organization_id) ON DELETE SET NULL,
  FOREIGN KEY (channel_endpoint_id,organization_id) REFERENCES channel_endpoints(id,organization_id) ON DELETE SET NULL
);
CREATE INDEX idx_conversations_inbox ON conversations(organization_id, status, last_message_at DESC);
CREATE UNIQUE INDEX idx_conversations_external ON conversations(channel_endpoint_id, external_id)
  WHERE external_id IS NOT NULL AND channel_endpoint_id IS NOT NULL;

CREATE TABLE messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL, conversation_id UUID NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('inbound','outbound')),
  sender TEXT NOT NULL CHECK (sender IN ('customer','agent','human','system')),
  body TEXT NOT NULL, language TEXT CHECK (language IN ('en','es')),
  external_id TEXT, metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (conversation_id,organization_id) REFERENCES conversations(id,organization_id) ON DELETE CASCADE
);
CREATE INDEX idx_messages_conversation ON messages(conversation_id, created_at);

CREATE TABLE leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  business_id UUID NOT NULL, location_id UUID, conversation_id UUID,
  name TEXT, contact TEXT, service_id TEXT,
  status lead_status NOT NULL DEFAULT 'new',
  answers JSONB NOT NULL DEFAULT '{}', language TEXT NOT NULL DEFAULT 'en',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  FOREIGN KEY (business_id,organization_id) REFERENCES businesses(id,organization_id) ON DELETE CASCADE,
  FOREIGN KEY (location_id,organization_id) REFERENCES locations(id,organization_id) ON DELETE SET NULL,
  FOREIGN KEY (conversation_id,organization_id) REFERENCES conversations(id,organization_id) ON DELETE SET NULL
);
CREATE INDEX idx_leads_org ON leads(organization_id, status, created_at DESC);

CREATE TABLE bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  business_id UUID NOT NULL, location_id UUID, conversation_id UUID, lead_id UUID,
  service_id TEXT, customer_name TEXT, customer_contact TEXT,
  starts_at TIMESTAMPTZ NOT NULL, ends_at TIMESTAMPTZ NOT NULL,
  status booking_status NOT NULL DEFAULT 'requested',
  calendar_execution_id UUID, resource_label TEXT, notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  CHECK (ends_at > starts_at),
  FOREIGN KEY (business_id,organization_id) REFERENCES businesses(id,organization_id) ON DELETE CASCADE,
  FOREIGN KEY (location_id,organization_id) REFERENCES locations(id,organization_id) ON DELETE SET NULL,
  FOREIGN KEY (conversation_id,organization_id) REFERENCES conversations(id,organization_id) ON DELETE SET NULL,
  FOREIGN KEY (lead_id,organization_id) REFERENCES leads(id,organization_id) ON DELETE SET NULL
);
CREATE INDEX idx_bookings_org_time ON bookings(organization_id, location_id, starts_at);

CREATE TABLE escalations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL, conversation_id UUID NOT NULL,
  trigger TEXT NOT NULL, summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','resolved')),
  resolved_by UUID REFERENCES users(id) ON DELETE SET NULL, resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (conversation_id,organization_id) REFERENCES conversations(id,organization_id) ON DELETE CASCADE
);
CREATE INDEX idx_escalations_org ON escalations(organization_id, status, created_at DESC);

-- RLS: verified-tenant for authenticated paths. Public widget/webhook lookup
-- is bound to the presented key/secret hash (same pattern as OAuth state):
-- the gateway sets app.channel_key_hash / app.webhook_secret_hash, reads the
-- one matching endpoint, then marks that tenant verified for the request.
DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['channel_endpoints','conversations','messages','leads','bookings','escalations'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I_all ON %I USING (
      organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
      AND current_setting('app.membership_verified',true)='true')
      WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
      AND current_setting('app.membership_verified',true)='true')$p$, t, t);
  END LOOP;
END $$;
CREATE POLICY endpoints_public_key_select ON channel_endpoints FOR SELECT USING (
  is_active AND public_key_hash IS NOT NULL
  AND public_key_hash = nullif(current_setting('app.channel_key_hash',true),''));
CREATE POLICY endpoints_webhook_select ON channel_endpoints FOR SELECT USING (
  is_active AND webhook_secret_hash IS NOT NULL
  AND webhook_secret_hash = nullif(current_setting('app.webhook_secret_hash',true),''));

GRANT SELECT,INSERT,UPDATE,DELETE ON channel_endpoints, conversations, messages, leads, bookings, escalations TO sheszo_app;
