-- Invitation accept flow: invitee is not a member yet, so RLS needs a
-- token-bound path. API sets app.invite_token_hash (SHA-256 of presented
-- token) in the transaction; code additionally requires the authenticated
-- verified email to match the invitation email before setting
-- app.invite_verified='true' and inserting the membership.
CREATE POLICY invitations_accept_select ON invitations FOR SELECT USING (
  token_hash = nullif(current_setting('app.invite_token_hash',true),'')
  AND accepted_at IS NULL AND expires_at > now());
CREATE POLICY invitations_accept_update ON invitations FOR UPDATE USING (
  token_hash = nullif(current_setting('app.invite_token_hash',true),'')
  AND accepted_at IS NULL AND expires_at > now())
  WITH CHECK (token_hash = nullif(current_setting('app.invite_token_hash',true),''));
DROP POLICY IF EXISTS members_insert ON organization_members;
CREATE POLICY members_insert ON organization_members FOR INSERT WITH CHECK (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND (user_id = nullif(current_setting('app.current_user_id',true),'')::uuid
       OR current_setting('app.membership_verified',true)='true'
       OR current_setting('app.invite_verified',true)='true'));
