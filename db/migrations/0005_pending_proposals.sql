ALTER TABLE tasks
  ADD COLUMN pending_proposal jsonb,
  ADD COLUMN pending_approval_id uuid REFERENCES approval_requests(id) ON DELETE SET NULL;

CREATE INDEX tasks_pending_approval_idx ON tasks (pending_approval_id)
  WHERE pending_approval_id IS NOT NULL;
