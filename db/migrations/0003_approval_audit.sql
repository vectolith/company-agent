ALTER TABLE approval_requests
  ADD COLUMN requested_by text NOT NULL DEFAULT 'system',
  ADD COLUMN decided_by text;

CREATE INDEX approval_requests_pending_idx ON approval_requests (requested_at)
  WHERE decision IS NULL;
