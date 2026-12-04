ALTER TABLE tasks
  ADD COLUMN description text NOT NULL DEFAULT '',
  ADD COLUMN input jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN output jsonb,
  ADD COLUMN last_error text,
  ADD COLUMN started_at timestamptz,
  ADD COLUMN finished_at timestamptz;

CREATE INDEX tasks_created_idx ON tasks (created_at DESC);
CREATE INDEX tasks_idempotency_idx ON tasks (project_id, idempotency_key);
