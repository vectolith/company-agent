export type Identifier = string;

export type ProjectStatus =
  | "discovery"
  | "active"
  | "blocked"
  | "paused"
  | "archived";

export type TaskStatus =
  | "queued"
  | "running"
  | "awaiting_approval"
  | "succeeded"
  | "failed"
  | "cancelled";

export type EvidenceStatus = "intended" | "attempted" | "verified";

export interface Project {
  id: Identifier;
  name: string;
  description: string;
  status: ProjectStatus;
  repositoryUrls: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: Identifier;
  projectId: Identifier;
  title: string;
  status: TaskStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Evidence {
  id: Identifier;
  taskId: Identifier;
  status: EvidenceStatus;
  summary: string;
  source?: string;
  recordedAt: string;
}

export interface ApprovalRequest {
  id: Identifier;
  taskId: Identifier;
  action: string;
  reason: string;
  requestedAt: string;
  decidedAt?: string;
  decision?: "approved" | "rejected";
}
