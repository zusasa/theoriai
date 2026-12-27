-- Sheszo Phase 1 foundation. UUID PKs, tenant isolation, hashed API keys, immutable audit.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TYPE org_role AS ENUM ('owner','admin','staff','read_only');
CREATE TYPE pilot_vertical AS ENUM ('home_services','lawyers','yoga_studios','dental_practices','other');
CREATE TABLE users (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), firebase_uid TEXT NOT NULL UNIQUE, email TEXT, display_name TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE organizations (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, vertical pilot_vertical NOT NULL DEFAULT 'other', timezone TEXT NOT NULL DEFAULT 'America/New_York', created_by UUID REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE organization_members (organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, role org_role NOT NULL DEFAULT 'staff', created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (organization_id,user_id));
CREATE INDEX idx_members_user ON organization_members(user_id);
CREATE TABLE locations (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, name TEXT NOT NULL, timezone TEXT NOT NULL DEFAULT 'America/New_York', address TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX idx_locations_org ON locations(organization_id);
CREATE TABLE invitations (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, email TEXT NOT NULL, role org_role NOT NULL DEFAULT 'staff' CHECK (role <> 'owner'), token_hash TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL, accepted_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(organization_id,email));
CREATE TABLE api_keys (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, name TEXT NOT NULL, key_prefix TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, scopes TEXT[] NOT NULL DEFAULT '{}', expires_at TIMESTAMPTZ, revoked_at TIMESTAMPTZ, last_used_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX idx_api_keys_org ON api_keys(organization_id);
CREATE TABLE audit_logs (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID REFERENCES organizations(id), actor_user_id UUID REFERENCES users(id), action TEXT NOT NULL, entity_type TEXT, entity_id TEXT, metadata JSONB NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX idx_audit_org_time ON audit_logs(organization_id, created_at DESC);
-- Immutability: grant app role INSERT/SELECT only on audit_logs in production (no UPDATE/DELETE).
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
-- Tenant policies keyed to per-transaction settings set by the API after membership check.
CREATE POLICY tenant_org ON organizations USING (id = current_setting('app.current_organization_id', true)::uuid);
CREATE POLICY tenant_members ON organization_members USING (organization_id = current_setting('app.current_organization_id', true)::uuid);
CREATE POLICY tenant_locations ON locations USING (organization_id = current_setting('app.current_organization_id', true)::uuid);
CREATE POLICY tenant_invitations ON invitations USING (organization_id = current_setting('app.current_organization_id', true)::uuid);
CREATE POLICY tenant_api_keys ON api_keys USING (organization_id = current_setting('app.current_organization_id', true)::uuid);
CREATE POLICY tenant_audit ON audit_logs USING (organization_id = current_setting('app.current_organization_id', true)::uuid);
