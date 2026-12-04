import type { Task, TaskStatus } from "../domain/types.js";

export interface CreateTaskInput {
  projectId: string;
  actorId?: string;
  title: string;
  description?: string;
  input?: Record<string, unknown>;
  idempotencyKey?: string;
}

export interface TaskExecutionInput { organizationId: string; input: Record<string, unknown>; pendingProposal?: unknown; pendingApprovalId?: string; }

export interface TaskDetails { task: Task; description: string; input: Record<string, unknown>; output: Record<string, unknown> | null; lastError: string | null; attempt: number; }

export interface TaskRepository {
  getDetails(projectId: string, taskId: string): Promise<TaskDetails | null>;
  getExecutionInput(projectId: string, taskId: string): Promise<TaskExecutionInput | null>;
  create(input: CreateTaskInput): Promise<Task>;
  getById(projectId: string, taskId: string): Promise<Task | null>;
  list(projectId: string, limit?: number): Promise<Task[]>;
  transition(input: {
    projectId: string;
    taskId: string;
    from: TaskStatus;
    to: TaskStatus;
    actorId: string;
    details?: Record<string, unknown>;
  }): Promise<Task>;
}

export function validateCreateTask(input: CreateTaskInput): void {
  if (!input.projectId.trim()) throw new Error("projectId is required");
  if (!input.title.trim()) throw new Error("Task title is required");
  if (input.title.length > 240) throw new Error("Task title must be 240 characters or fewer");
  if ((input.description ?? "").length > 20_000) throw new Error("Task description is too long");
}
