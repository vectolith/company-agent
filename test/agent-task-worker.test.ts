import assert from "node:assert/strict";
import { test } from "node:test";
import { AgentTaskWorker } from "../src/execution/agent-task-worker.js";
import type { AgentProposal } from "../src/intelligence/agent-runtime.js";

function task() { return { id: "task-1", projectId: "project-1", title: "Read issues", status: "running" as const, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }; }
function proposal(tool: string): AgentProposal { return { organizationId: "org-1", projectId: "project-1", taskId: "task-1", model: "local", proposal: { tool, arguments: { repositoryUrl: "https://github.com/org/repo" }, reason: "Read project issues" }, observations: [], contextRecordCount: 0, contextTruncated: false }; }

test("worker claims a durable task, plans with project scope and completes a low-risk tool", async () => {
  let completed: Record<string, unknown> | undefined;
  let failed = "";
  const queue = { claimNext: async () => task(), complete: async (_id: string, _worker: string, output: Record<string, unknown>) => { completed = output; return task(); }, fail: async (_id: string, _worker: string, error: string) => { failed = error; return task(); } } as never;
  const tasks = { getExecutionInput: async () => ({ organizationId: "org-1", input: { objective: "List open issues" } }) } as never;
  let received: Record<string, unknown> | undefined;
  let planningCalls = 0;
  const runtime = { propose: async (input: Record<string, unknown>) => { received = input; planningCalls += 1; return planningCalls === 1 ? proposal("github.issues.list") : { ...proposal("no_action"), proposal: { tool: "no_action", arguments: null, reason: "No further action required" } }; }, executeProposed: async () => ({ tool: "github.issues.list", output: { token: "github_pat_12345678901234567890", aws: "AKIA1234567890ABCDEF" }, durationMilliseconds: 5 }) } as never;
  const tools = { describe: () => [{ name: "github.issues.list", capability: "github:read", risk: "low", requiresApproval: false }] } as never;
  const worker = new AgentTaskWorker(queue, tasks, runtime, tools, { request: async () => ({ id: "approval-1" }) } as never, { workerId: "worker-1", modelName: "local-model" });
  assert.equal(await worker.processOne(), true);
  assert.equal(failed, "");
  assert.equal(received?.organizationId, "org-1");
  assert.equal((received?.principal as { projectIds: Set<string> }).projectIds.has("project-1"), true);
  assert.equal(completed?.status, "completed");
  assert.equal(planningCalls, 2);
  assert.equal((completed?.observations as unknown[]).length, 1);
  const savedOutput = JSON.stringify(completed?.observations);
  assert.ok(savedOutput.includes("[REDACTED GITHUB TOKEN]"));
  assert.ok(savedOutput.includes("[REDACTED AWS KEY]"));
  assert.ok(!savedOutput.includes("github_pat_12345678901234567890"));
});

test("worker records no-action proposals without invoking a tool", async () => {
  let completed: Record<string, unknown> | undefined;
  const queue = { claimNext: async () => task(), complete: async (_id: string, _worker: string, output: Record<string, unknown>) => { completed = output; return task(); }, fail: async () => task() } as never;
  const tasks = { getExecutionInput: async () => ({ organizationId: "org-1", input: {} }) } as never;
  const runtime = { propose: async () => ({ ...proposal("no_action"), proposal: { tool: "no_action", arguments: null, reason: "Insufficient context" } }), executeProposed: async () => { throw new Error("must not execute"); } } as never;
  const worker = new AgentTaskWorker(queue, tasks, runtime, { describe: () => [] } as never, { request: async () => ({ id: "approval-1" }) } as never, { workerId: "worker-1", modelName: "local-model" });
  await worker.processOne();
  assert.equal(completed?.status, "no_action");
});

test("worker pauses elevated-risk action and persists its exact proposal for approval", async () => {
  let request: Record<string, unknown> | undefined;
  let completed = false;
  const queue = { claimNext: async () => task(), complete: async () => { completed = true; return task(); }, fail: async () => task() } as never;
  const tasks = { getExecutionInput: async () => ({ organizationId: "org-1", input: { objective: "Modify deployment settings" } }) } as never;
  const proposed = proposal("github.repository.write");
  const runtime = { propose: async () => proposed, approvalAction: () => "tool-execution:github.repository.write:digest" } as never;
  const tools = { describe: () => [{ name: "github.repository.write", capability: "github:write", risk: "high", requiresApproval: true }] } as never;
  const approvals = { request: async (input: Record<string, unknown>) => { request = input; return { id: "approval-1" }; } } as never;
  const worker = new AgentTaskWorker(queue, tasks, runtime, tools, approvals, { workerId: "worker-1", modelName: "local-model" });
  await worker.processOne();
  assert.equal(completed, false);
  assert.equal(request?.taskId, "task-1");
  assert.equal(request?.action, "tool-execution:github.repository.write:digest");
  assert.deepEqual(request?.proposal, proposed);
});

test("worker resumes the exact persisted proposal only after durable approval", async () => {
  let completed: Record<string, unknown> | undefined;
  let executedApprovalId = "";
  const saved = proposal("github.repository.write");
  const queue = { claimNext: async () => task(), complete: async (_id: string, _worker: string, output: Record<string, unknown>) => { completed = output; return task(); }, fail: async () => task() } as never;
  const tasks = { getExecutionInput: async () => ({ organizationId: "org-1", input: {}, pendingProposal: saved, pendingApprovalId: "approval-1" }) } as never;
  const runtime = { executeApproved: async (input: { proposal: AgentProposal; principal: unknown; approvalId: string }) => { executedApprovalId = input.approvalId; assert.deepEqual(input.proposal, saved); return { tool: "github.repository.write", output: { changed: true }, durationMilliseconds: 4 }; }, propose: async () => ({ ...saved, proposal: { tool: "no_action", arguments: null, reason: "PR created" } }) } as never;
  const approvals = { request: async () => { throw new Error("must not request a second approval"); } } as never;
  const worker = new AgentTaskWorker(queue, tasks, runtime, { describe: () => [] } as never, approvals, { workerId: "worker-1", modelName: "local-model" });
  await worker.processOne();
  assert.equal(executedApprovalId, "approval-1");
  assert.equal(completed?.status, "completed");
  assert.equal((completed?.observations as unknown[]).length, 1);
});
