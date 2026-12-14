import type { Pool } from "pg";
import type { Task, TaskStatus } from "../domain/types.js";
import type { WorkerQueue } from "./worker-queue.js";

interface TaskRow {
  id: string;
  project_id: string;
  title: string;
  status: TaskStatus;
  created_at: Date;
  updated_at: Date;
}

function mapTask(row: TaskRow): Task {
  return { id: row.id, projectId: row.project_id, title: row.title, status: row.status,
    createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString() };
}

export class PostgresWorkerQueue implements WorkerQueue {
  constructor(private readonly pool: Pool) {}

  async claimNext(workerId: string, leaseMilliseconds = 30_000): Promise<Task | null> {
    if (!workerId.trim()) throw new Error("workerId is required");
    const leaseMs = Math.max(5_000, Math.min(300_000, Math.floor(leaseMilliseconds)));
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<TaskRow>(
        `WITH candidate AS (
           SELECT id FROM tasks WHERE status = 'queued' AND attempt < max_attempts
           ORDER BY created_at ASC FOR UPDATE SKIP LOCKED LIMIT 1
         )
         UPDATE tasks t SET status = 'running', attempt = attempt + 1,
           lease_owner = $1, lease_expires_at = now() + ($2 * interval '1 millisecond'),
           heartbeat_at = now(), started_at = COALESCE(started_at, now()), finished_at = NULL,
           last_error = NULL, output = '{}'::jsonb, updated_at = now()
         FROM candidate WHERE t.id = candidate.id
         RETURNING t.id, t.project_id, t.title, t.status, t.created_at, t.updated_at`,
        [workerId, leaseMs],
      );
      const row = result.rows[0];
      if (!row) {
        await client.query("COMMIT");
        return null;
      }
      await client.query(
        `INSERT INTO audit_events (organization_id, project_id, task_id, actor_id, event_type, outcome, details)
         SELECT organization_id, $1, $2, $3, 'task.claimed', 'succeeded', $4::jsonb FROM projects WHERE id = $1`,
        [row.project_id, row.id, workerId, JSON.stringify({ leaseMilliseconds: leaseMs })],
      );
      await client.query("COMMIT");
      return mapTask(row);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async heartbeat(taskId: string, workerId: string, leaseMilliseconds = 30_000): Promise<boolean> {
    const leaseMs = Math.max(5_000, Math.min(300_000, Math.floor(leaseMilliseconds)));
    const result = await this.pool.query(
      `UPDATE tasks SET heartbeat_at = now(), lease_expires_at = now() + ($3 * interval '1 millisecond'), updated_at = now()
       WHERE id = $1 AND lease_owner = $2 AND status = 'running' AND lease_expires_at > now()`,
      [taskId, workerId, leaseMs],
    );
    return result.rowCount === 1;
  }

  async cancelRunning(taskId: string, projectId: string, actorId: string): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<TaskRow>(
        `UPDATE tasks SET status = 'cancelled', last_error = 'Cancelled by operator',
           finished_at = now(), lease_owner = NULL, lease_expires_at = NULL,
           heartbeat_at = NULL, updated_at = now()
         WHERE id = $1 AND project_id = $2 AND status = 'running'
         RETURNING id, project_id, title, status, created_at, updated_at`,
        [taskId, projectId],
      );
      const row = result.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return false;
      }
      await client.query(
        `INSERT INTO audit_events (organization_id, project_id, task_id, actor_id, event_type, outcome, details)
         SELECT organization_id, $1, $2, $3, 'task.cancelled', 'succeeded', $4::jsonb
         FROM projects WHERE id = $1`,
        [projectId, taskId, actorId, JSON.stringify({ previousStatus: "running" })],
      );
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async complete(taskId: string, workerId: string, output: Record<string, unknown> = {}): Promise<Task> {
    return this.finish(taskId, workerId, "succeeded", output, null);
  }

  async fail(taskId: string, workerId: string, error: string): Promise<Task> {
    return this.finish(taskId, workerId, "failed", {}, error.slice(0, 8_000));
  }

  private async finish(taskId: string, workerId: string, status: "succeeded" | "failed", output: Record<string, unknown>, error: string | null): Promise<Task> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<TaskRow>(
        `UPDATE tasks SET status = CASE WHEN $3 = 'failed' AND attempt < max_attempts THEN 'queued' ELSE $3 END,
           output = $4::jsonb, last_error = $5,
           pending_proposal = CASE WHEN $3 = 'succeeded' THEN NULL ELSE pending_proposal END,
           pending_approval_id = CASE WHEN $3 = 'succeeded' THEN NULL ELSE pending_approval_id END,
           finished_at = CASE WHEN $3 = 'failed' AND attempt < max_attempts THEN NULL ELSE now() END,
           lease_owner = NULL, lease_expires_at = NULL, updated_at = now()
         WHERE id = $1 AND lease_owner = $2 AND status = 'running' AND lease_expires_at > now()
         RETURNING id, project_id, title, status, created_at, updated_at`,
        [taskId, workerId, status, JSON.stringify(output), error],
      );
      const row = result.rows[0];
      if (!row) throw new Error("Task lease lost or task is not running");
      await client.query(
        `INSERT INTO audit_events (organization_id, project_id, task_id, actor_id, event_type, outcome, details)
         SELECT organization_id, $1, $2, $3, CASE WHEN $4 = 'failed' AND $6 = 'queued' THEN 'task.attempt_failed' ELSE 'task.' || $4 END,
         CASE WHEN $6 = 'queued' THEN 'retrying' ELSE $4 END, $5::jsonb FROM projects WHERE id = $1`,
        [row.project_id, row.id, workerId, status, JSON.stringify({ error }), row.status],
      );
      await client.query("COMMIT");
      return mapTask(row);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async recoverExpiredLeases(): Promise<number> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `UPDATE tasks SET
           status = CASE WHEN attempt < max_attempts THEN 'queued' ELSE 'failed' END,
           last_error = 'Worker lease expired',
           finished_at = CASE WHEN attempt < max_attempts THEN NULL ELSE now() END,
           lease_owner = NULL, lease_expires_at = NULL, updated_at = now()
         WHERE status = 'running' AND (lease_expires_at <= now() OR lease_expires_at IS NULL)
         RETURNING id, project_id, status`,
      );
      for (const row of result.rows as Array<{ id: string; project_id: string; status: TaskStatus }>) {
        await client.query(
          `INSERT INTO audit_events (organization_id, project_id, task_id, actor_id, event_type, outcome, details)
           SELECT organization_id, $1, $2, 'system', 'task.lease_expired', 'recovered', $3::jsonb FROM projects WHERE id = $1`,
          [row.project_id, row.id, JSON.stringify({ nextStatus: row.status })],
        );
      }
      await client.query("COMMIT");
      return result.rowCount ?? 0;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
