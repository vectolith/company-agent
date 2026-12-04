CREATE TABLE worker_instances (
  id text PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now(),
  heartbeat_at timestamptz NOT NULL DEFAULT now(),
  stopped_at timestamptz,
  last_task_id uuid REFERENCES tasks(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stopped'))
);

CREATE INDEX worker_instances_heartbeat_idx ON worker_instances (heartbeat_at DESC);
