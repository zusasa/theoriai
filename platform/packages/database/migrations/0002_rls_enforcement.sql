-- Sheszo RLS enforcement: app connects as non-owner role; migrations run as owner.
-- Per-transaction settings set by API: app.current_firebase_uid, app.current_user_id,
-- app.current_organization_id, app.membership_verified ('true' only after code membership check).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sheszo_app') THEN
    CREATE ROLE sheszo_app NOLOGIN; -- production: CREATE USER ... ; GRANT sheszo_app TO that user;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO sheszo_app;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM sheszo_app;
GRANT SELECT,INSERT,UPDATE ON users TO sheszo_app;
GRANT SELECT,INSERT,UPDATE ON organizations TO sheszo_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON organization_members, locations, invitations, api_keys TO sheszo_app;
GRANT SELECT,INSERT ON audit_logs TO sheszo_app; -- immutable: no UPDATE/DELETE

DROP POLICY IF EXISTS tenant_org ON organizations;
DROP POLICY IF EXISTS tenant_members ON organization_members;
DROP POLICY IF EXISTS tenant_locations ON locations;
DROP POLICY IF EXISTS tenant_invitations ON invitations;
DROP POLICY IF EXISTS tenant_api_keys ON api_keys;
DROP POLICY IF EXISTS tenant_audit ON audit_logs;

ALTER TABLE users ENABLE ROW LEVEL SECURITY; ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE organization_members FORCE ROW LEVEL SECURITY;
ALTER TABLE locations FORCE ROW LEVEL SECURITY;
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
ALTER TABLE api_keys FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;

-- users: own row by firebase uid; fellow members visible inside a verified tenant.
CREATE POLICY users_select ON users FOR SELECT USING (
  firebase_uid = nullif(current_setting('app.current_firebase_uid',true),'')
  OR (current_setting('app.membership_verified',true)='true' AND EXISTS (
    SELECT 1 FROM organization_members m WHERE m.user_id=users.id
      AND m.organization_id=nullif(current_setting('app.current_organization_id',true),'')::uuid)));
CREATE POLICY users_insert ON users FOR INSERT WITH CHECK (
  firebase_uid = nullif(current_setting('app.current_firebase_uid',true),''));
CREATE POLICY users_update ON users FOR UPDATE USING (
  firebase_uid = nullif(current_setting('app.current_firebase_uid',true),''))
  WITH CHECK (firebase_uid = nullif(current_setting('app.current_firebase_uid',true),''));

-- organizations: insert only the pre-generated tenant id set for this txn;
-- select own-membership orgs (list-mine) or the verified tenant.
CREATE POLICY org_insert ON organizations FOR INSERT WITH CHECK (
  id = nullif(current_setting('app.current_organization_id',true),'')::uuid);
CREATE POLICY org_select ON organizations FOR SELECT USING (
  (id = nullif(current_setting('app.current_organization_id',true),'')::uuid
     AND current_setting('app.membership_verified',true)='true')
  OR created_by = nullif(current_setting('app.current_user_id',true),'')::uuid
  OR EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id=organizations.id
     AND m.user_id=nullif(current_setting('app.current_user_id',true),'')::uuid));
CREATE POLICY org_update ON organizations FOR UPDATE USING (
  id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true')
  WITH CHECK (id = nullif(current_setting('app.current_organization_id',true),'')::uuid);

-- members: own rows always (membership check + list-mine); full roster only in verified tenant.
CREATE POLICY members_select ON organization_members FOR SELECT USING (
  user_id = nullif(current_setting('app.current_user_id',true),'')::uuid
  OR (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
      AND current_setting('app.membership_verified',true)='true'));
CREATE POLICY members_insert ON organization_members FOR INSERT WITH CHECK (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND (user_id = nullif(current_setting('app.current_user_id',true),'')::uuid
       OR current_setting('app.membership_verified',true)='true'));
CREATE POLICY members_update ON organization_members FOR UPDATE USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true')
  WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid);
CREATE POLICY members_delete ON organization_members FOR DELETE USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');

-- tenant tables: verified tenant only.
CREATE POLICY locations_all ON locations USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true')
  WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');
CREATE POLICY invitations_all ON invitations USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true')
  WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');
CREATE POLICY api_keys_all ON api_keys USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true')
  WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');

-- audit: read inside verified tenant; insert as self into current tenant (covers org creation).
CREATE POLICY audit_select ON audit_logs FOR SELECT USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');
CREATE POLICY audit_insert ON audit_logs FOR INSERT WITH CHECK (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND actor_user_id = nullif(current_setting('app.current_user_id',true),'')::uuid);
