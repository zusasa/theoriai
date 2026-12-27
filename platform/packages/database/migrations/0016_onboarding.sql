-- Real-user onboarding: persisted progress + business profile/branding.
-- Postgres remains the core; Firebase Auth is identity only, Firestore is
-- landing demoLeads/realtime only — no duplicated business model.
ALTER TABLE businesses ADD COLUMN website TEXT, ADD COLUMN email TEXT,
  ADD COLUMN phone TEXT, ADD COLUMN description TEXT, ADD COLUMN logo_url TEXT,
  ADD COLUMN brand_color TEXT CHECK (brand_color IS NULL OR brand_color ~ '^#[0-9a-fA-F]{6}$'),
  ADD COLUMN chat_position TEXT NOT NULL DEFAULT 'bottom-right'
    CHECK (chat_position IN ('bottom-right','bottom-left')),
  ADD COLUMN welcome_message TEXT;

CREATE TABLE onboarding_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
  business_id UUID,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed')),
  current_step INT NOT NULL DEFAULT 1 CHECK (current_step BETWEEN 1 AND 7),
  data JSONB NOT NULL DEFAULT '{}',
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);
ALTER TABLE onboarding_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE onboarding_progress FORCE ROW LEVEL SECURITY;
CREATE POLICY onboarding_own ON onboarding_progress USING (
  user_id = nullif(current_setting('app.current_user_id',true),'')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.current_user_id',true),'')::uuid);
GRANT SELECT,INSERT,UPDATE,DELETE ON onboarding_progress TO sheszo_app;
