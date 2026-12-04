import type { Pool, PoolClient } from "pg";
import type { ApprovalRepository, ApprovalRequestRecord } from "./approval-repository.js";

interface ApprovalRow {
  id: string;
  task_id: string;
  action: string;
  reason: string;
  requested_by: string;
  requested_at: Date;
  decision: "approved" | "rejected" | null;
  decided_by: string | null;
  decided_at: Date | null;
}

function mapApproval(row: ApprovalRow): ApprovalRequestRecord {
  return {
    id: row.id,
    taskId: row.task_id,
    action: row.action,
    reason: row.reason,
    requestedBy: row.requested_by,
    requestedAt: row.requested_at.toISOString(),
    ...(row.decision ? { decision: row.decision } : {}),
    ...(row.decided_by ? { decidedBy: row.decided_by } : {}),
    ...(row.decided_at ? { decidedAt: row.decided_at.toISOString() } : {}),
  };
}

async function audit(client: PoolClient, projectId: string, taskId: string, actor: string, event: string, details: object) {
  await client.query(
    `INSERT INTO audit_events (organization_id, project_id, task_id, actor_id, event_type, outcome, details)
     SELECT organization_id, $1, $2, $3, $4, 'succeeded', $5::jsonb FROM projects WHERE id = $1`,
    [projectId, taskId, actor, event, JSON.stringify(details)],
  );
}

export class PostgresApprovalRepository implements ApprovalRepository {
  constructor(private readonly pool: Pool) {}

  async request(input: { projectId: string; taskId: string; action: string; reason: string; requestedBy: string; proposal?: unknown }): Promise<ApprovalRequestRecord> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const taskResult = await client.query<{ status: string }>(
        "SELECT status FROM tasks WHERE id = $1 AND project_id = $2 FOR UPDATE",
        [input.taskId, input.projectId],
      );
      const task = taskResult.rows[0];
      if (!task || (task.status !== "running" && task.status !== "awaiting_approval")) {
        throw new Error("Task is not eligible for an approval request in this project");
      }
      if (task.status === "running") {
        await client.query(
          "UPDATE tasks SET status = 'awaiting_approval', lease_owner = NULL, lease_expires_at = NULL, heartbeat_at = NULL, updated_at = now() WHERE id = $1 AND project_id = $2",
          [input.taskId, input.projectId],
        );
        await audit(client, input.projectId, input.taskId, input.requestedBy, "task.awaiting_approval", { reason: input.reason });
      }
      const result = await client.query<ApprovalRow>(
        "INSERT INTO approval_requests (task_id, action, reason, requested_by) VALUES ($1, $2, $3, $4) RETURNING id, task_id, action, reason, requested_by, requested_at, decision, decided_by, decided_at",
        [input.taskId, input.action, input.reason, input.requestedBy],
      );
      const row = result.rows[0];
      if (!row) throw new Error("Approval request insert returned no row");
      if (input.proposal !== undefined) {
        await client.query(
          "UPDATE tasks SET pending_proposal = $2::jsonb, pending_approval_id = $3 WHERE id = $1 AND project_id = $4",
          [input.taskId, JSON.stringify(input.proposal), row.id, input.projectId],
        );
      }
      await audit(client, input.projectId, input.taskId, input.requestedBy, "approval.requested", { approvalId: row.id, action: input.action });
      await client.query("COMMIT");
      return mapApproval(row);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async decide(input: { projectId: string; approvalId: string; decision: "approved" | "rejected"; decidedBy: string }): Promise<ApprovalRequestRecord> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<ApprovalRow>(
        `UPDATE approval_requests ar SET decision = $3, decided_by = $4, decided_at = now()
         FROM tasks t WHERE ar.id = $2 AND ar.task_id = t.id AND t.project_id = $1 AND ar.decision IS NULL AND (t.pending_approval_id IS NULL OR t.pending_approval_id = ar.id)
         RETURNING ar.id, ar.task_id, ar.action, ar.reason, ar.requested_by, ar.requested_at, ar.decision, ar.decided_by, ar.decided_at`,
        [input.projectId, input.approvalId, input.decision, input.decidedBy],
      );
      const row = result.rows[0];
      if (!row) throw new Error("Approval not found, outside project scope, or already decided");
      const taskUpdate = await client.query(
        "UPDATE tasks SET status = $2, updated_at = now(), finished_at = CASE WHEN $2 = 'cancelled' THEN now() ELSE NULL END, pending_proposal = CASE WHEN $2 = 'cancelled' THEN NULL ELSE pending_proposal END, pending_approval_id = CASE WHEN $2 = 'cancelled' THEN NULL ELSE pending_approval_id END WHERE id = $1 AND project_id = $3 AND status = 'awaiting_approval'",
        [row.task_id, input.decision === "approved" ? "queued" : "cancelled", input.projectId],
      );
      if (!taskUpdate.rowCount) throw new Error("Approval decision could not resume the task in its current state");
      await audit(client, input.projectId, row.task_id, input.decidedBy, "approval.decided", { approvalId: row.id, decision: input.decision, taskStatus: input.decision === "approved" ? "queued" : "cancelled" });
      await client.query("COMMIT");
      return mapApproval(row);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async isApprovedForAction(projectId: string, taskId: string, approvalId: string, action: string): Promise<boolean> {
    const result = await this.pool.query(
      "SELECT 1 FROM approval_requests ar JOIN tasks t ON t.id = ar.task_id WHERE t.project_id = $1 AND ar.task_id = $2 AND ar.id = $3 AND ar.action = $4 AND ar.decision = 'approved' AND (t.pending_approval_id IS NULL OR t.pending_approval_id = ar.id)",
      [projectId, taskId, approvalId, action],
    );
    return result.rowCount === 1;
  }

  async listPending(projectId: string): Promise<ApprovalRequestRecord[]> {
    const result = await this.pool.query<ApprovalRow>(
      `SELECT ar.id, ar.task_id, ar.action, ar.reason, ar.requested_by, ar.requested_at, ar.decision, ar.decided_by, ar.decided_at
       FROM approval_requests ar JOIN tasks t ON t.id = ar.task_id
       WHERE t.project_id = $1 AND ar.decision IS NULL ORDER BY ar.requested_at ASC`,
      [projectId],
    );
    return result.rows.map(mapApproval);
  }
}
