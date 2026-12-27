-- Two onboarding paths: personal account or business account.
ALTER TABLE onboarding_progress
  ADD COLUMN account_type TEXT CHECK (account_type IN ('personal','business')),
  DROP CONSTRAINT onboarding_progress_current_step_check,
  ADD CONSTRAINT onboarding_progress_current_step_check
    CHECK (current_step BETWEEN 1 AND 8);
ALTER TABLE users
  ADD COLUMN account_type TEXT CHECK (account_type IN ('personal','business')),
  ADD COLUMN interests TEXT[] NOT NULL DEFAULT '{}';
-- Existing in-flight/completed onboarding was the business path.
UPDATE onboarding_progress SET account_type='business'
 WHERE account_type IS NULL AND (organization_id IS NOT NULL OR current_step > 2);
