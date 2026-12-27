-- Optimistic concurrency for Admin Studio draft editing: every draft save
-- bumps revision; stale editors get 409 instead of overwriting each other.
-- Draft saves never touch the published version (immutability trigger 0009);
-- only publish changes the live agent.
ALTER TABLE agent_config_versions ADD COLUMN revision INT NOT NULL DEFAULT 1;
ALTER TABLE agent_config_versions ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
