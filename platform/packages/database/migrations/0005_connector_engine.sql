-- Sheszo Phase 3: Connector Engine + Permission & Execution Engine.
-- KEY RULE: the agent never connects directly to Gmail/Calendar/CRM/Stripe.
-- It requests an action; the backend checks grant + permission level +
-- approval policy, retrieves the vaulted credential, executes the typed
-- adapter, and records execution + approval + usage + audit.
-- Connect-once: a connection belongs to the organization and is reusable
-- across agents/locations via connection_grants with separate permissions.
-- Credentials are stored only as AES-256-GCM envelope fields (ciphertext,
-- IV, auth tag, key version); plaintext never leaves the vault service.
-- Raw SQL + RLS kept deliberately (Prisma evaluated/not adopted): composite
-- tenant FKs and FORCE RLS below are stronger than the starter schema.

CREATE TYPE connection_status AS ENUM ('pending','connected','disconnected','error');
CREATE TYPE permission_level AS ENUM ('read','write','destructive','financial');
CREATE TYPE approval_policy AS ENUM ('auto','always','never');
CREATE TYPE execution_status AS ENUM ('pending_approval','approved','executing','succeeded','failed','rejected');
CREATE TYPE approval_status AS ENUM ('pending','approved','rejected');
CREATE TYPE execution_actor_type AS ENUM ('user','agent','system');

-- Platform tool registry (catalog data; app role SELECT-only, like presets).
-- Published tool definitions are versioned and never silently changed.
CREATE TABLE connector_tools (
  name TEXT PRIMARY KEY CHECK (name ~ '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$'),
  provider TEXT NOT NULL,
  display_name TEXT NOT NULL,
  description TEXT NOT NULL,
  permission_level permission_level NOT NULL,
  approval_default approval_policy NOT NULL DEFAULT 'auto',
  input_schema JSONB NOT NULL,
  output_schema JSONB NOT NULL,
  version INT NOT NULL DEFAULT 1 CHECK (version > 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO connector_tools(name,provider,display_name,description,permission_level,approval_default,input_schema,output_schema) VALUES
('google_calendar.list_events','google','List calendar events','List events on a Google Calendar in a time window.','read','auto',
 '{"type":"object","properties":{"calendarId":{"type":"string","default":"primary"},"timeMin":{"type":"string","format":"date-time"},"timeMax":{"type":"string","format":"date-time"},"maxResults":{"type":"integer","minimum":1,"maximum":250,"default":50}},"required":["timeMin","timeMax"],"additionalProperties":false}',
 '{"type":"object","properties":{"events":{"type":"array"}},"additionalProperties":true}'),
('google_calendar.create_event','google','Create calendar event','Create an event (booking) on a Google Calendar.','write','always',
 '{"type":"object","properties":{"calendarId":{"type":"string","default":"primary"},"summary":{"type":"string"},"description":{"type":"string"},"location":{"type":"string"},"start":{"type":"object","properties":{"dateTime":{"type":"string","format":"date-time"},"timeZone":{"type":"string"}},"required":["dateTime"]},"end":{"type":"object","properties":{"dateTime":{"type":"string","format":"date-time"},"timeZone":{"type":"string"}},"required":["dateTime"]},"attendees":{"type":"array","items":{"type":"string","format":"email"}}},"required":["summary","start","end"],"additionalProperties":false}',
 '{"type":"object","properties":{"eventId":{"type":"string"},"htmlLink":{"type":"string"}},"additionalProperties":true}'),
('gmail.search_messages','google','Search Gmail messages','Search messages in the connected Gmail account.','read','auto',
 '{"type":"object","properties":{"query":{"type":"string"},"maxResults":{"type":"integer","minimum":1,"maximum":100,"default":20}},"required":["query"],"additionalProperties":false}',
 '{"type":"object","properties":{"messages":{"type":"array"}},"additionalProperties":true}'),
('gmail.send_message','google','Send Gmail message','Send an email from the connected Gmail account.','write','always',
 '{"type":"object","properties":{"to":{"type":"array","items":{"type":"string","format":"email"},"minItems":1},"cc":{"type":"array","items":{"type":"string","format":"email"}},"subject":{"type":"string"},"body":{"type":"string"},"threadId":{"type":"string"}},"required":["to","subject","body"],"additionalProperties":false}',
 '{"type":"object","properties":{"messageId":{"type":"string"},"threadId":{"type":"string"}},"additionalProperties":true}')
ON CONFLICT (name) DO UPDATE SET provider=EXCLUDED.provider, display_name=EXCLUDED.display_name,
  description=EXCLUDED.description, permission_level=EXCLUDED.permission_level,
  approval_default=EXCLUDED.approval_default, input_schema=EXCLUDED.input_schema,
  output_schema=EXCLUDED.output_schema, updated_at=now();

CREATE TABLE connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider ~ '^[a-z][a-z0-9_]*$'),
  account_label TEXT NOT NULL,
  external_account_id TEXT,
  status connection_status NOT NULL DEFAULT 'pending',
  scopes TEXT[] NOT NULL DEFAULT '{}',
  -- AES-256-GCM envelope (SecretReference): never plaintext, never returned by API.
  credential_ciphertext TEXT,
  credential_iv TEXT,
  credential_tag TEXT,
  credential_key_version INT,
  credential_algorithm TEXT CHECK (credential_algorithm IS NULL OR credential_algorithm = 'aes-256-gcm'),
  connected_by UUID REFERENCES users(id),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  CHECK ((credential_ciphertext IS NULL) = (credential_iv IS NULL)
     AND (credential_ciphertext IS NULL) = (credential_tag IS NULL)
     AND (credential_ciphertext IS NULL) = (credential_key_version IS NULL)),
  CHECK (status <> 'connected' OR credential_ciphertext IS NOT NULL)
);
CREATE INDEX idx_connections_org ON connections(organization_id, provider);
CREATE UNIQUE INDEX connections_external_account_key
  ON connections(organization_id, provider, external_account_id)
  WHERE external_account_id IS NOT NULL;

-- A grant authorizes ONE tool on ONE connection, optionally scoped to one
-- agent config and/or one location (NULL = all agents / all locations).
-- Separate grants = separate permissions per agent/location on the same
-- connect-once account. The agent can never create grants for itself:
-- grant writes require owner/admin in the API.
CREATE TABLE connection_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  connection_id UUID NOT NULL,
  agent_config_id UUID,
  location_id UUID,
  tool_name TEXT NOT NULL REFERENCES connector_tools(name),
  permission_level permission_level NOT NULL,
  approval_policy approval_policy NOT NULL DEFAULT 'auto',
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  FOREIGN KEY (connection_id, organization_id) REFERENCES connections(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY (agent_config_id, organization_id) REFERENCES agent_configs(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY (location_id, organization_id) REFERENCES locations(id, organization_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX connection_grants_scope_key ON connection_grants(
  organization_id, connection_id, tool_name,
  COALESCE(agent_config_id, '00000000-0000-0000-0000-000000000000'::uuid),
  COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX idx_connection_grants_org ON connection_grants(organization_id, connection_id);

-- OAuth state: only the SHA-256 hash is stored; single-use, expiring.
-- Callback is unauthenticated (provider redirect), so RLS needs a
-- state-hash-bound path like the invitation-accept path in 0003.
CREATE TABLE oauth_states (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  account_label TEXT NOT NULL,
  scopes TEXT[] NOT NULL DEFAULT '{}',
  state_hash TEXT NOT NULL UNIQUE,
  created_by UUID NOT NULL REFERENCES users(id),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_oauth_states_org ON oauth_states(organization_id);

CREATE TABLE execution_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  connection_id UUID NOT NULL,
  grant_id UUID,
  agent_config_id UUID,
  location_id UUID,
  tool_name TEXT NOT NULL REFERENCES connector_tools(name),
  permission_level permission_level NOT NULL,
  status execution_status NOT NULL,
  idempotency_key TEXT NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 200),
  input JSONB NOT NULL,
  output JSONB,
  error_code TEXT,
  error_message TEXT,
  provider_request_id TEXT,
  actor_type execution_actor_type NOT NULL DEFAULT 'user',
  actor_user_id UUID REFERENCES users(id),
  reason TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  executed_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  UNIQUE (organization_id, idempotency_key),
  FOREIGN KEY (connection_id, organization_id) REFERENCES connections(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY (grant_id, organization_id) REFERENCES connection_grants(id, organization_id) ON DELETE SET NULL,
  FOREIGN KEY (agent_config_id, organization_id) REFERENCES agent_configs(id, organization_id) ON DELETE SET NULL,
  FOREIGN KEY (location_id, organization_id) REFERENCES locations(id, organization_id) ON DELETE SET NULL
);
CREATE INDEX idx_executions_org_time ON execution_requests(organization_id, requested_at DESC);
CREATE INDEX idx_executions_connection_time ON execution_requests(connection_id, requested_at DESC);
CREATE INDEX idx_executions_org_status ON execution_requests(organization_id, status);

CREATE TABLE approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  execution_request_id UUID NOT NULL,
  status approval_status NOT NULL DEFAULT 'pending',
  requested_by UUID REFERENCES users(id),
  decided_by UUID REFERENCES users(id),
  decision_note TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  UNIQUE (execution_request_id),
  FOREIGN KEY (execution_request_id, organization_id) REFERENCES execution_requests(id, organization_id) ON DELETE CASCADE,
  CHECK ((status = 'pending') = (decided_at IS NULL))
);
CREATE INDEX idx_approvals_org_status ON approvals(organization_id, status, created_at DESC);

-- Immutable usage ledger: corrections are compensating entries, never edits.
CREATE TABLE usage_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  connection_id UUID,
  execution_request_id UUID,
  tool_name TEXT,
  event_type TEXT NOT NULL,
  units NUMERIC(12,4) NOT NULL DEFAULT 1,
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (connection_id, organization_id) REFERENCES connections(id, organization_id) ON DELETE SET NULL,
  FOREIGN KEY (execution_request_id, organization_id) REFERENCES execution_requests(id, organization_id) ON DELETE SET NULL
);
CREATE INDEX idx_usage_org_time ON usage_ledger(organization_id, created_at DESC);

-- RLS: verified-tenant contract (0002) on every tenant table.
ALTER TABLE connector_tools ENABLE ROW LEVEL SECURITY;
ALTER TABLE connector_tools FORCE ROW LEVEL SECURITY;
ALTER TABLE connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE connections FORCE ROW LEVEL SECURITY;
ALTER TABLE connection_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE connection_grants FORCE ROW LEVEL SECURITY;
ALTER TABLE oauth_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_states FORCE ROW LEVEL SECURITY;
ALTER TABLE execution_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE execution_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE approvals FORCE ROW LEVEL SECURITY;
ALTER TABLE usage_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_ledger FORCE ROW LEVEL SECURITY;

CREATE POLICY connector_tools_select ON connector_tools FOR SELECT USING (is_active);

-- Connections: verified tenant, plus the OAuth-callback path. The callback
-- sets app.oauth_verified='true' only after presenting a valid, unexpired,
-- unconsumed state secret AND exchanging the code with the provider; the
-- tenant is taken from the state row, never from the request.
CREATE POLICY connections_all ON connections USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND (current_setting('app.membership_verified',true)='true'
       OR current_setting('app.oauth_verified',true)='true'))
  WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND (current_setting('app.membership_verified',true)='true'
       OR current_setting('app.oauth_verified',true)='true'));

CREATE POLICY connection_grants_all ON connection_grants USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true')
  WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');

CREATE POLICY oauth_states_tenant ON oauth_states USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true')
  WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');
CREATE POLICY oauth_states_callback_select ON oauth_states FOR SELECT USING (
  state_hash = nullif(current_setting('app.oauth_state_hash',true),'')
  AND consumed_at IS NULL AND expires_at > now());
CREATE POLICY oauth_states_callback_update ON oauth_states FOR UPDATE USING (
  state_hash = nullif(current_setting('app.oauth_state_hash',true),'')
  AND consumed_at IS NULL AND expires_at > now())
  WITH CHECK (state_hash = nullif(current_setting('app.oauth_state_hash',true),''));

CREATE POLICY execution_requests_all ON execution_requests USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true')
  WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');

CREATE POLICY approvals_all ON approvals USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true')
  WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');

CREATE POLICY usage_ledger_select ON usage_ledger FOR SELECT USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');
CREATE POLICY usage_ledger_insert ON usage_ledger FOR INSERT WITH CHECK (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');

GRANT SELECT ON connector_tools TO sheszo_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON connections, connection_grants, oauth_states,
  execution_requests, approvals TO sheszo_app;
GRANT SELECT,INSERT ON usage_ledger TO sheszo_app; -- immutable: no UPDATE/DELETE
