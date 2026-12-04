CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('discovery','active','blocked','paused','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name)
);

CREATE TABLE repositories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  provider text NOT NULL,
  repository_url text NOT NULL,
  default_branch text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, repository_url)
);

CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  title text NOT NULL,
  status text NOT NULL CHECK (status IN ('queued','running','awaiting_approval','succeeded','failed','cancelled')),
  idempotency_key text UNIQUE,
  attempt integer NOT NULL DEFAULT 0 CHECK (attempt >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memory_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
  record_type text NOT NULL CHECK (record_type IN ('fact','decision','observation','plan','summary')),
  content text NOT NULL,
  source_ref text,
  confidence numeric(4,3) CHECK (confidence BETWEEN 0 AND 1),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE approval_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  action text NOT NULL,
  reason text NOT NULL,
  decision text CHECK (decision IN ('approved','rejected')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  project_id uuid REFERENCES projects(id),
  task_id uuid REFERENCES tasks(id),
  actor_id text NOT NULL,
  event_type text NOT NULL,
  outcome text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX memory_records_org_created_idx ON memory_records (organization_id, created_at DESC);
CREATE INDEX memory_records_project_created_idx ON memory_records (project_id, created_at DESC);
CREATE INDEX tasks_project_status_idx ON tasks (project_id, status);
CREATE INDEX audit_events_project_created_idx ON audit_events (project_id, created_at DESC);
