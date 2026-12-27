-- Phase 4 prerequisite: explicit businesses layer.
-- account(organization) -> businesses -> locations/agents/workflows.
-- Additive + backward compatible: one business backfilled per organization;
-- existing APIs keep working (trigger fills business_id on legacy inserts).
CREATE TABLE businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL, vertical pilot_vertical NOT NULL DEFAULT 'other',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id)
);
CREATE INDEX idx_businesses_org ON businesses(organization_id);
INSERT INTO businesses(organization_id,name,vertical)
  SELECT id,name,vertical FROM organizations;

ALTER TABLE locations ADD COLUMN business_id UUID;
UPDATE locations l SET business_id=b.id FROM businesses b WHERE b.organization_id=l.organization_id;
ALTER TABLE locations ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE locations ADD CONSTRAINT locations_business_fk
  FOREIGN KEY (business_id,organization_id) REFERENCES businesses(id,organization_id) ON DELETE CASCADE;

ALTER TABLE agent_configs ADD COLUMN business_id UUID;
UPDATE agent_configs a SET business_id=b.id FROM businesses b WHERE b.organization_id=a.organization_id;
ALTER TABLE agent_configs ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE agent_configs ADD CONSTRAINT agent_configs_business_fk
  FOREIGN KEY (business_id,organization_id) REFERENCES businesses(id,organization_id) ON DELETE CASCADE;

-- Legacy inserts (pre-businesses API paths) get the org's first business.
CREATE OR REPLACE FUNCTION fill_business_id() RETURNS trigger AS $$
BEGIN
  IF NEW.business_id IS NULL THEN
    SELECT id INTO NEW.business_id FROM businesses
     WHERE organization_id=NEW.organization_id ORDER BY created_at LIMIT 1;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER locations_fill_business BEFORE INSERT ON locations
  FOR EACH ROW EXECUTE FUNCTION fill_business_id();
CREATE TRIGGER agent_configs_fill_business BEFORE INSERT ON agent_configs
  FOR EACH ROW EXECUTE FUNCTION fill_business_id();

ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE businesses FORCE ROW LEVEL SECURITY;
CREATE POLICY businesses_all ON businesses USING (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true')
  WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');
GRANT SELECT,INSERT,UPDATE,DELETE ON businesses TO sheszo_app;

-- New organizations get their first business automatically.
CREATE OR REPLACE FUNCTION create_default_business() RETURNS trigger AS $$
BEGIN
  INSERT INTO businesses(organization_id,name,vertical) VALUES (NEW.id,NEW.name,NEW.vertical);
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
CREATE TRIGGER organizations_create_business AFTER INSERT ON organizations
  FOR EACH ROW EXECUTE FUNCTION create_default_business();
