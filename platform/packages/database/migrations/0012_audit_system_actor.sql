-- Channel gateway/runtime writes audit rows with no human actor (system).
-- Allow insert when tenant context is verified (widget key / webhook secret /
-- membership), matching other tenant tables; immutability grants unchanged.
CREATE POLICY audit_logs_system_insert ON audit_logs FOR INSERT WITH CHECK (
  organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
  AND current_setting('app.membership_verified',true)='true');
