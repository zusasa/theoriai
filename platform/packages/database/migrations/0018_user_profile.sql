-- User profile: avatar URL (Firebase Storage download URL when configured).
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
-- Profile membership list: a user may see businesses of orgs they belong to.
CREATE POLICY businesses_member_select ON businesses FOR SELECT USING (
  EXISTS (SELECT 1 FROM organization_members m
          WHERE m.organization_id=businesses.organization_id
            AND m.user_id=nullif(current_setting('app.current_user_id',true),'')::uuid));
