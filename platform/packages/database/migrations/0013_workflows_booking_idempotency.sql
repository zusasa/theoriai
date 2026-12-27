-- Checklist remainder: booking idempotency + workflow engine tables.
ALTER TABLE bookings ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX bookings_idempotency_key ON bookings(organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE workflows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  business_id UUID NOT NULL, location_id UUID,
  name TEXT NOT NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('missed_call','appointment_reminder','lead_qualified','booking_created','manual')),
  conditions JSONB NOT NULL DEFAULT '{}',
  delay_minutes INT NOT NULL DEFAULT 0 CHECK (delay_minutes >= 0),
  action TEXT NOT NULL CHECK (action IN ('send_message','escalate','create_task')),
  action_config JSONB NOT NULL DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  FOREIGN KEY (business_id,organization_id) REFERENCES businesses(id,organization_id) ON DELETE CASCADE,
  FOREIGN KEY (location_id,organization_id) REFERENCES locations(id,organization_id) ON DELETE SET NULL
);
CREATE TABLE workflow_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL, workflow_id UUID NOT NULL,
  conversation_id UUID, booking_id UUID, lead_id UUID,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','succeeded','failed','cancelled')),
  attempts INT NOT NULL DEFAULT 0, max_attempts INT NOT NULL DEFAULT 3,
  run_at TIMESTAMPTZ NOT NULL DEFAULT now(), started_at TIMESTAMPTZ, finished_at TIMESTAMPTZ,
  input JSONB NOT NULL DEFAULT '{}', output JSONB, error TEXT,
  idempotency_key TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  FOREIGN KEY (workflow_id,organization_id) REFERENCES workflows(id,organization_id) ON DELETE CASCADE,
  FOREIGN KEY (conversation_id,organization_id) REFERENCES conversations(id,organization_id) ON DELETE SET NULL,
  FOREIGN KEY (booking_id,organization_id) REFERENCES bookings(id,organization_id) ON DELETE SET NULL,
  FOREIGN KEY (lead_id,organization_id) REFERENCES leads(id,organization_id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX workflow_runs_idempotency ON workflow_runs(organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX idx_workflow_runs_due ON workflow_runs(status, run_at);
DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['workflows','workflow_runs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I_all ON %I USING (
      organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
      AND current_setting('app.membership_verified',true)='true')
      WITH CHECK (organization_id = nullif(current_setting('app.current_organization_id',true),'')::uuid
      AND current_setting('app.membership_verified',true)='true')$p$, t, t);
  END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE,DELETE ON workflows, workflow_runs TO sheszo_app;
