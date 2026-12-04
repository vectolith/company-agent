import assert from "node:assert/strict";
import { test } from "node:test";
import { AgentRuntime } from "../src/intelligence/agent-runtime.js";
import { ToolRegistry } from "../src/execution/tool-registry.js";
import type { ModelProvider } from "../src/models/provider.js";
import type { ContextAssembler } from "../src/intelligence/context-assembler.js";

const principal = {
  subjectId: "agent",
  projectIds: new Set(["project-1"]),
  capabilities: new Set(["docs:read"]),
};

test("model proposes a tool action but execution remains approval-gated", async () => {
  const model: ModelProvider = {
    generate: async () => ({
      provider: "test", model: "test-model",
      content: JSON.stringify({ tool: "docs.read", arguments: { key: "readme" }, reason: "Read project documentation" }),
      durationMilliseconds: 1,
    }),
  };
  const context = {
    assemble: async () => ({ organizationId: "org-1", projectId: "project-1", records: [], text: "", truncated: false }),
  } as unknown as ContextAssembler;
  const tools = new ToolRegistry();
  let executions = 0;
  let executedTaskId: string | undefined;
  tools.register({
    name: "docs.read", description: "Read docs", capability: "docs:read",
    risk: "high", requiresApproval: true, timeoutMilliseconds: 1000, maxOutputBytes: 100,
    validateInput: (value): value is { key: string } =>
      typeof value === "object" && value !== null && typeof (value as { key?: unknown }).key === "string",
    execute: async (_args, _signal, execution) => { executions += 1; executedTaskId = execution.taskId; return { ok: true }; },
  });
  let approved = false;
  const approvals = { isApprovedForAction: async (_projectId: string, _taskId: string, _approvalId: string, _action: string) => approved } as never;
  const runtime = new AgentRuntime(model, context, tools, approvals);
  const proposal = await runtime.propose({
    organizationId: "org-1", projectId: "project-1", taskId: "task-1", principal,
    modelName: "local-model", objective: "Read the README",
  });
  assert.equal(executions, 0);
  await assert.rejects(runtime.executeApproved({ proposal, principal, approvalId: "approval-1" }), /matching durable project-scoped approval/);
  assert.equal(executions, 0);
  approved = true;
  await runtime.executeApproved({ proposal, principal, approvalId: "approval-1" });
  assert.equal(executions, 1);
  assert.equal(executedTaskId, "task-1");
});

test("rejects malformed model proposals", async () => {
  const model: ModelProvider = {
    generate: async () => ({ provider: "test", model: "test", content: "run shell command", durationMilliseconds: 1 }),
  };
  const context = {
    assemble: async () => ({ organizationId: "org-1", projectId: "project-1", records: [], text: "", truncated: false }),
  } as unknown as ContextAssembler;
  await assert.rejects(
    new AgentRuntime(model, context, new ToolRegistry(), { isApprovedForAction: async () => false } as never).propose({
      organizationId: "org-1", projectId: "project-1", taskId: "task-1", principal,
      modelName: "local-model", objective: "Do something",
    }),
    /JSON action object/,
  );
});
