import type { Pool, PoolClient } from "pg";
import type { Task, TaskStatus } from "../domain/types.js";
import { canTransition } from "./state-machine.js";
import type { CreateTaskInput, TaskRepository } from "./task-repository.js";

interface TaskRow {
  id: string;
  project_id: string;
  title: string;
  status: TaskStatus;
  created_at: Date;
  updated_at: Date;
}

function mapTask(row: TaskRow): Task {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

async function appendAudit(
  client: PoolClient,
  projectId: string,
  taskId: string,
  actorId: string,
  eventType: string,
  outcome: string,
  details: Record<string, unknown>,
): Promise<void> {
  await client.query(
    `INSERT INTO audit_events (organization_id, project_id, task_id, actor_id, event_type, outcome, details)
     SELECT organization_id, $1, $2, $3, $4, $5, $6::jsonb
     FROM projects WHERE id = $1`,
    [projectId, taskId, actorId, eventType, outcome, JSON.stringify(details)],
  );
}

export class PostgresTaskRepository implements TaskRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: CreateTaskInput): Promise<Task> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<TaskRow>(
        `INSERT INTO tasks (project_id, title, description, input, idempotency_key, status)
         VALUES ($1, $2, $3, $4::jsonb, $5, 'queued')
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING id, project_id, title, status, created_at, updated_at`,
        [input.projectId, input.title.trim(), input.description ?? "", JSON.stringify(input.input ?? {}), input.idempotencyKey ?? null],
      );
      let row = result.rows[0];
      if (!row && input.idempotencyKey) {
        const existing = await client.query<TaskRow>(
          "SELECT id, project_id, title, status, created_at, updated_at FROM tasks WHERE project_id = $1 AND idempotency_key = $2",
          [input.projectId, input.idempotencyKey],
        );
        row = existing.rows[0];
      }
      if (!row) throw new Error("Task could not be created; idempotency key may belong to another project");
      if (result.rows[0]) {
        await appendAudit(client, input.projectId, row.id, input.actorId ?? "system", "task.created", "succeeded", { title: row.title });
      }
      await client.query("COMMIT");
      return mapTask(row);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async getDetails(projectId: string, taskId: string): Promise<{ task: Task; description: string; input: Record<string, unknown>; output: Record<string, unknown> | null; lastError: string | null; attempt: number } | null> {
    const result = await this.pool.query<TaskRow & { description: string; input: Record<string, unknown>; output: Record<string, unknown> | null; last_error: string | null; attempt: number }>(
      "SELECT id, project_id, title, status, created_at, updated_at, description, input, output, last_error, attempt FROM tasks WHERE project_id = $1 AND id = $2",
      [projectId, taskId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      task: mapTask(row),
      description: row.description,
      input: row.input,
      output: row.output,
      lastError: row.last_error,
      attempt: row.attempt,
    };
  }

  async getExecutionInput(projectId: string, taskId: string): Promise<{ organizationId: string; input: Record<string, unknown>; pendingProposal?: unknown; pendingApprovalId?: string } | null> {
    const result = await this.pool.query<{ organization_id: string; input: Record<string, unknown>; pending_proposal: unknown | null; pending_approval_id: string | null }>(
      "SELECT p.organization_id, t.input, t.pending_proposal, t.pending_approval_id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE t.project_id = $1 AND t.id = $2",
      [projectId, taskId],
    );
    const row = result.rows[0];
    return row ? { organizationId: row.organization_id, input: row.input, ...(row.pending_proposal ? { pendingProposal: row.pending_proposal } : {}), ...(row.pending_approval_id ? { pendingApprovalId: row.pending_approval_id } : {}) } : null;
  }

  async getById(projectId: string, taskId: string): Promise<Task | null> {
    const result = await this.pool.query<TaskRow>(
      "SELECT id, project_id, title, status, created_at, updated_at FROM tasks WHERE project_id = $1 AND id = $2",
      [projectId, taskId],
    );
    return result.rows[0] ? mapTask(result.rows[0]) : null;
  }

  async list(projectId: string, limit = 50): Promise<Task[]> {
    const result = await this.pool.query<TaskRow>(
      "SELECT id, project_id, title, status, created_at, updated_at FROM tasks WHERE project_id = $1 ORDER BY created_at DESC LIMIT $2",
      [projectId, Math.max(1, Math.min(200, Math.floor(limit)))],
    );
    return result.rows.map(mapTask);
  }

  async transition(input: {
    projectId: string;
    taskId: string;
    from: TaskStatus;
    to: TaskStatus;
    actorId: string;
    details?: Record<string, unknown>;
  }): Promise<Task> {
    if (input.to === "running") throw new Error("Only the worker queue may claim a task");
    if (!canTransition(input.from, input.to)) throw new Error(`Invalid task transition: ${input.from} -> ${input.to}`);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<TaskRow>(
        `UPDATE tasks SET status = $3, updated_at = now(),
           last_error = CASE WHEN $3 = 'queued' THEN NULL ELSE last_error END,
           output = CASE WHEN $3 = 'queued' THEN '{}'::jsonb ELSE output END,
           lease_owner = NULL, lease_expires_at = NULL, heartbeat_at = NULL,
           finished_at = CASE WHEN $3 IN ('succeeded','failed','cancelled') THEN now() ELSE NULL END
         WHERE project_id = $1 AND id = $2 AND status = $4
         RETURNING id, project_id, title, status, created_at, updated_at`,
        [input.projectId, input.taskId, input.to, input.from],
      );
      const row = result.rows[0];
      if (!row) throw new Error("Task transition conflict: task missing or status changed");
      await appendAudit(client, input.projectId, input.taskId, input.actorId, "task.transition", "succeeded", {
        from: input.from,
        to: input.to,
        ...(input.details ?? {}),
      });
      await client.query("COMMIT");
      return mapTask(row);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
