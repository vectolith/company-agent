ALTER TABLE tasks
  ADD COLUMN lease_owner text,
  ADD COLUMN lease_expires_at timestamptz,
  ADD COLUMN heartbeat_at timestamptz,
  ADD COLUMN max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 50);

CREATE INDEX tasks_claimable_idx ON tasks (created_at)
  WHERE status = 'queued';
CREATE INDEX tasks_expired_lease_idx ON tasks (lease_expires_at)
  WHERE status = 'running';
