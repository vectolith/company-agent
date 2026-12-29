import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Pool } from "pg";
import { PostgresOrganizationRepository } from "../src/registry/organization-repository.js";
import { PostgresProjectRepository } from "../src/registry/postgres-project-repository.js";
import { PostgresTaskRepository } from "../src/execution/postgres-task-repository.js";
import { PostgresWorkerQueue } from "../src/execution/postgres-worker-queue.js";
import { PostgresMemoryRepository } from "../src/memory/postgres-memory-repository.js";
import { PostgresApprovalRepository } from "../src/policy/postgres-approval-repository.js";

const enabled = process.env.RUN_POSTGRES_INTEGRATION === "1" && Boolean(process.env.DATABASE_URL);
const pool = enabled ? new Pool({ connectionString: process.env.DATABASE_URL, max: 3 }) : null;
after(async () => { await pool?.end(); });

test("PostgreSQL repositories preserve project isolation, leases, approvals and audit records", { skip: !enabled }, async () => {
  assert.ok(pool);
  const organizations = new PostgresOrganizationRepository(pool);
  const projects = new PostgresProjectRepository(pool);
  const tasks = new PostgresTaskRepository(pool);
  const workers = new PostgresWorkerQueue(pool);
  const memory = new PostgresMemoryRepository(pool);
  const approvals = new PostgresApprovalRepository(pool);
  const organization = await organizations.create("integration-" + crypto.randomUUID());
  let projectId = "";
  try {
    const project = await projects.create({ organizationId: organization.id, name: "integration-project" });
    projectId = project.id;
    assert.equal(await projects.getById("00000000-0000-0000-0000-000000000000", project.id), null);
    await memory.create({ organizationId: organization.id, recordType: "decision", content: "company policy" });
    await memory.create({ organizationId: organization.id, projectId: project.id, recordType: "fact", content: "project fact" });
    const recalled = await memory.retrieve({ organizationId: organization.id, projectId: project.id });
    assert.deepEqual(recalled.map((record) => record.content), ["project fact", "company policy"]);
    const task = await tasks.create({ projectId: project.id, title: "integration task", idempotencyKey: crypto.randomUUID() });
    const idempotencyKey = "integration-idempotency-" + task.id;
    const duplicateTask = await tasks.create({ projectId: project.id, title: "duplicate request must reuse task", idempotencyKey });
    const sameTask = await tasks.create({ projectId: project.id, title: "different retry payload", idempotencyKey });
    assert.equal(sameTask.id, duplicateTask.id);
    const claimed = await workers.claimNext("integration-worker", 10_000);
    assert.equal(claimed?.id, task.id);
    const waiting = await tasks.transition({ projectId: project.id, taskId: task.id, from: "running", to: "awaiting_approval", actorId: "integration-worker" });
    assert.equal(waiting.status, "awaiting_approval");
    const approval = await approvals.request({ projectId: project.id, taskId: task.id, action: "tool-execution:test:hash", reason: "integration approval", requestedBy: "integration-test" });
    const decided = await approvals.decide({ projectId: project.id, approvalId: approval.id, decision: "approved", decidedBy: "integration-operator" });
    assert.equal(decided.decision, "approved");
    const reclaimed = await workers.claimNext("integration-worker-2", 10_000);
    assert.equal(reclaimed?.id, task.id);
    assert.equal(await approvals.isApprovedForAction(project.id, task.id, approval.id, "tool-execution:test:hash"), true);
    assert.equal(await approvals.isApprovedForAction(project.id, task.id, approval.id, "different-action"), false);
    const completed = await workers.complete(task.id, "integration-worker-2", { verified: true });
    assert.equal(completed.status, "succeeded");
    // The idempotency retry above intentionally creates one additional queued task.
    // Drain it before asserting which task the global worker queue claims next.
    const duplicateClaim = await workers.claimNext("integration-idempotency-worker", 10_000);
    assert.equal(duplicateClaim?.id, duplicateTask.id);
    const duplicateCompleted = await workers.complete(duplicateTask.id, "integration-idempotency-worker", { idempotent: true });
    assert.equal(duplicateCompleted.status, "succeeded");
    const proposalTask = await tasks.create({ projectId: project.id, title: "approval proposal task", idempotencyKey: crypto.randomUUID() });
    const proposalClaim = await workers.claimNext("proposal-worker", 10_000);
    assert.equal(proposalClaim?.id, proposalTask.id);
    const savedProposal = { organizationId: organization.id, projectId: project.id, taskId: proposalTask.id, model: "test-model", proposal: { tool: "github.repository.write", arguments: { branch: "agent/update" }, reason: "Create a reviewed branch" }, contextRecordCount: 0, contextTruncated: false };
    const exactAction = "tool-execution:github.repository.write:integration-digest";
    const proposalApproval = await approvals.request({ projectId: project.id, taskId: proposalTask.id, action: exactAction, reason: "Write operation", requestedBy: "integration-worker", proposal: savedProposal });
    const awaiting = await tasks.getExecutionInput(project.id, proposalTask.id);
    assert.deepEqual(awaiting?.pendingProposal, savedProposal);
    assert.equal(awaiting?.pendingApprovalId, proposalApproval.id);
    await approvals.decide({ projectId: project.id, approvalId: proposalApproval.id, decision: "approved", decidedBy: "integration-operator" });
    const resumedClaim = await workers.claimNext("proposal-worker-2", 10_000);
    assert.equal(resumedClaim?.id, proposalTask.id);
    assert.equal(await approvals.isApprovedForAction(project.id, proposalTask.id, proposalApproval.id, exactAction), true);
    assert.equal(await approvals.isApprovedForAction(project.id, task.id, proposalApproval.id, exactAction), false);
    const resumedInput = await tasks.getExecutionInput(project.id, proposalTask.id);
    assert.deepEqual(resumedInput?.pendingProposal, savedProposal);
    await workers.complete(proposalTask.id, "proposal-worker-2", { approved: true });
    const clearedProposal = await tasks.getExecutionInput(project.id, proposalTask.id);
    assert.equal(clearedProposal?.pendingProposal, undefined);
    assert.equal(clearedProposal?.pendingApprovalId, undefined);
    assert.equal(await approvals.isApprovedForAction(project.id, proposalTask.id, proposalApproval.id, exactAction), false);
    const retryTask = await tasks.create({ projectId: project.id, title: "retry integration task", idempotencyKey: crypto.randomUUID() });
    const firstClaim = await workers.claimNext("retry-worker-1", 10_000);
    assert.equal(firstClaim?.id, retryTask.id);
    const retried = await workers.fail(retryTask.id, "retry-worker-1", "transient failure");
    assert.equal(retried.status, "queued");
    const secondClaim = await workers.claimNext("retry-worker-2", 10_000);
    assert.equal(secondClaim?.id, retryTask.id);
    const retryComplete = await workers.complete(retryTask.id, "retry-worker-2", { recovered: true });
    assert.equal(retryComplete.status, "succeeded");
    const cancelTask = await tasks.create({ projectId: project.id, title: "running cancellation task", idempotencyKey: crypto.randomUUID() });
    const cancelClaim = await workers.claimNext("cancel-worker", 10_000);
    assert.equal(cancelClaim?.id, cancelTask.id);
    assert.equal(await workers.cancelRunning(cancelTask.id, project.id, "integration-operator"), true);
    assert.equal(await workers.heartbeat(cancelTask.id, "cancel-worker", 10_000), false);
    await assert.rejects(workers.complete(cancelTask.id, "cancel-worker", { mustNotComplete: true }), /Task lease lost or task is not running/);
    assert.equal(await workers.cancelRunning(cancelTask.id, project.id, "integration-operator"), false);
    const cancelledRow = await pool.query("SELECT status FROM tasks WHERE id = $1", [cancelTask.id]);
    assert.equal(cancelledRow.rows[0]?.status, "cancelled");
    const audit = await pool.query("SELECT count(*)::int AS count FROM audit_events WHERE project_id = $1", [project.id]);
    assert.ok((audit.rows[0]?.count ?? 0) >= 6);
  } finally {
    if (projectId) {
      await pool.query("DELETE FROM audit_events WHERE organization_id = $1", [organization.id]);
      await pool.query("DELETE FROM memory_records WHERE organization_id = $1", [organization.id]);
      await pool.query("DELETE FROM approval_requests WHERE task_id IN (SELECT id FROM tasks WHERE project_id = $1)", [projectId]);
      await pool.query("DELETE FROM tasks WHERE project_id = $1", [projectId]);
      await pool.query("DELETE FROM projects WHERE id = $1", [projectId]);
    }
    await pool.query("DELETE FROM organizations WHERE id = $1", [organization.id]);
  }
});