import type { Task, TaskStatus } from "../domain/types.js";
import type { CreateTaskInput, TaskRepository } from "./task-repository.js";
import { canTransition } from "./state-machine.js";
import { validateCreateTask } from "./task-repository.js";

export class TaskService {
  constructor(private readonly repository: TaskRepository) {}

  async create(input: CreateTaskInput): Promise<Task> {
    validateCreateTask(input);
    return this.repository.create({ ...input, title: input.title.trim() });
  }

  getDetails(projectId: string, taskId: string) {
    if (!projectId.trim() || !taskId.trim()) throw new Error("Project and task IDs are required");
    return this.repository.getDetails(projectId, taskId);
  }

  getExecutionInput(projectId: string, taskId: string): Promise<{ organizationId: string; input: Record<string, unknown>; pendingProposal?: unknown; pendingApprovalId?: string } | null> {
    if (!projectId.trim() || !taskId.trim()) throw new Error("Project and task IDs are required");
    return this.repository.getExecutionInput(projectId, taskId);
  }

  get(projectId: string, taskId: string): Promise<Task | null> {
    if (!projectId.trim() || !taskId.trim()) throw new Error("Project and task IDs are required");
    return this.repository.getById(projectId, taskId);
  }

  list(projectId: string, limit?: number): Promise<Task[]> {
    if (!projectId.trim()) throw new Error("projectId is required");
    return this.repository.list(projectId, limit);
  }

  async transition(input: {
    projectId: string;
    taskId: string;
    from: TaskStatus;
    to: TaskStatus;
    actorId: string;
    details?: Record<string, unknown>;
  }): Promise<Task> {
    if (!input.actorId.trim()) throw new Error("actorId is required");
    if (input.to === "running") throw new Error("Only the worker queue may claim a task");
    if (!canTransition(input.from, input.to)) throw new Error(`Invalid task transition: ${input.from} -> ${input.to}`);
    return this.repository.transition(input);
  }
}
