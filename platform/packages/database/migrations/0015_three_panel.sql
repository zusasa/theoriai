-- Three-panel gaps: Test Live Chat isolation + Developer embed installations.
-- Additive only. Test conversations never create real leads/bookings/
-- escalations/workflows; promotion is an explicit authenticated action.
ALTER TABLE conversations ADD COLUMN is_test BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN test_config_source TEXT CHECK (test_config_source IN ('draft','published'));
CREATE INDEX idx_conversations_test ON conversations(organization_id, is_test, last_message_at DESC);

-- One installation record per channel endpoint. public_id is a ROUTING
-- identifier for embed/share links only — never an auth credential for
-- internal data. The widget key itself stays hashed server-side.
CREATE TABLE channel_installations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  channel_endpoint_id UUID NOT NULL,
  public_id TEXT NOT NULL UNIQUE CHECK (public_id ~ '^shz_[a-z0-9]{16,64}$'),
  allowed_origins TEXT[] NOT NULL DEFAULT '{}',
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  UNIQUE (channel_endpoint_id),
  FOREIGN KEY (channel_endpoint_id, organization_id)
    REFERENCES channel_endpoints(id, organization_id) ON DELETE CASCADE
);
ALTER TABLE channel_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE channel_installations FORCE ROW LEVEL SECURITY;
CREATE POLICY channel_installations_tenant ON channel_installations USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true')
  WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');
-- Public embed/share resolution: bound to the presented routing id only.
CREATE POLICY channel_installations_public_select ON channel_installations
  FOR SELECT USING (is_enabled
    AND public_id = nullif(current_setting('app.public_install_id',true),''));
GRANT SELECT,INSERT,UPDATE,DELETE ON channel_installations TO sheszo_app;
