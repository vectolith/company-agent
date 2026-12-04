import assert from "node:assert/strict";
import { test } from "node:test";
import type { Task, TaskStatus } from "../src/domain/types.js";
import type { CreateTaskInput, TaskRepository } from "../src/execution/task-repository.js";
import { TaskService } from "../src/execution/task-service.js";

class MemoryTaskRepository implements TaskRepository {
  private readonly tasks = new Map<string, Task>();
  async create(input: CreateTaskInput): Promise<Task> {
    const now = new Date().toISOString();
    const task: Task = { id: "task-1", projectId: input.projectId, title: input.title, status: "queued", createdAt: now, updatedAt: now };
    this.tasks.set(task.id, task);
    return task;
  }
  async getDetails(projectId: string, taskId: string) { const task = await this.getById(projectId, taskId); return task ? { task, description: "", input: {}, output: null, lastError: null, attempt: 0 } : null; }
  async getExecutionInput(): Promise<null> { return null; }
  async getById(projectId: string, taskId: string): Promise<Task | null> {
    const task = this.tasks.get(taskId);
    return task?.projectId === projectId ? task : null;
  }
  async list(projectId: string): Promise<Task[]> {
    return [...this.tasks.values()].filter((task) => task.projectId === projectId);
  }
  async transition(input: { projectId: string; taskId: string; from: TaskStatus; to: TaskStatus; actorId: string }): Promise<Task> {
    const task = await this.getById(input.projectId, input.taskId);
    if (!task || task.status !== input.from) throw new Error("Task transition conflict");
    const updated = { ...task, status: input.to, updatedAt: new Date().toISOString() };
    this.tasks.set(task.id, updated);
    return updated;
  }
}

test("creates a queued task and prevents bypassing worker claims", async () => {
  const service = new TaskService(new MemoryTaskRepository());
  const created = await service.create({ projectId: "project-1", title: "Implement registry" });
  assert.equal(created.status, "queued");
  await assert.rejects(service.transition({ projectId: "project-1", taskId: created.id, from: "queued", to: "running", actorId: "test" }), /Only the worker queue/);
});

test("rejects blank task titles", async () => {
  const service = new TaskService(new MemoryTaskRepository());
  await assert.rejects(service.create({ projectId: "project-1", title: " " }), /Task title is required/);
});
