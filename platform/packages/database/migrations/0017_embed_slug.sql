-- Embed system: human business slug resolves to the installation server-side
-- (routing only). cdn.sheszo.app is NOT configured/deployed by us; the
-- loader is API-served at /v1/widget.js until the owner connects the domain.
ALTER TABLE channel_installations ADD COLUMN slug TEXT UNIQUE
  CHECK (slug IS NULL OR slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$');
UPDATE channel_installations ci SET slug = o.slug
  FROM organizations o WHERE o.id = ci.organization_id AND ci.slug IS NULL
  AND NOT EXISTS (SELECT 1 FROM channel_installations x WHERE x.slug = o.slug);
DROP POLICY channel_installations_public_select ON channel_installations;
CREATE POLICY channel_installations_public_select ON channel_installations
  FOR SELECT USING (is_enabled AND (
    public_id = nullif(current_setting('app.public_install_id',true),'')
    OR slug = nullif(current_setting('app.public_install_id',true),'')));
