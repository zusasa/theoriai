-- Section 5: published configuration is immutable at the database layer.
-- Edits create/update the draft row only; publish/rollback change status,
-- never the config document of a published/archived version.
CREATE OR REPLACE FUNCTION forbid_published_config_mutation() RETURNS trigger AS $$
BEGIN
  IF OLD.status IN ('published','archived') AND NEW.config IS DISTINCT FROM OLD.config THEN
    RAISE EXCEPTION 'published agent config version % is immutable; edit the draft', OLD.id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER agent_config_versions_immutable
  BEFORE UPDATE ON agent_config_versions
  FOR EACH ROW EXECUTE FUNCTION forbid_published_config_mutation();

-- Alias endpoints (/businesses/:id/configuration, /agents/:id/versions)
-- resolve business/agent -> organization for members before tenant context.
CREATE POLICY businesses_member_select ON businesses FOR SELECT USING (
  EXISTS (SELECT 1 FROM organization_members m
    WHERE m.organization_id = businesses.organization_id
      AND m.user_id = nullif(current_setting('app.current_user_id',true),'')::uuid));
CREATE POLICY agent_configs_member_select ON agent_configs FOR SELECT USING (
  EXISTS (SELECT 1 FROM organization_members m
    WHERE m.organization_id = agent_configs.organization_id
      AND m.user_id = nullif(current_setting('app.current_user_id',true),'')::uuid));
