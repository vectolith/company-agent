import assert from "node:assert/strict";
import { test } from "node:test";
import { ToolRegistry } from "../src/execution/tool-registry.js";

const principal = {
  subjectId: "operator",
  projectIds: new Set(["project-a"]),
  capabilities: new Set(["repo:read", "repo:write"]),
};

test("executes a validated low-risk tool inside its project scope", async () => {
  const registry = new ToolRegistry();
  registry.register({
    name: "repo.read",
    description: "Read repository metadata",
    capability: "repo:read",
    risk: "low",
    requiresApproval: false,
    timeoutMilliseconds: 1000,
    maxOutputBytes: 1024,
    validateInput: (value): value is { path: string } =>
      typeof value === "object" && value !== null && typeof (value as { path?: unknown }).path === "string",
    execute: async ({ path }) => ({ path }),
  });
  const result = await registry.execute({
    name: "repo.read", organizationId: "org-1", projectId: "project-a", principal, arguments: { path: "README.md" },
  });
  assert.deepEqual(result.output, { path: "README.md" });
});

test("requires approval for high-impact tools and denies cross-project execution", async () => {
  const registry = new ToolRegistry();
  registry.register({
    name: "repo.write",
    description: "Write repository content",
    capability: "repo:write",
    risk: "high",
    requiresApproval: true,
    timeoutMilliseconds: 1000,
    maxOutputBytes: 1024,
    validateInput: (value): value is { content: string } =>
      typeof value === "object" && value !== null && typeof (value as { content?: unknown }).content === "string",
    execute: async () => ({ ok: true }),
  });
  await assert.rejects(registry.execute({
    name: "repo.write", organizationId: "org-1", projectId: "project-a", principal, arguments: { content: "x" },
  }), /Explicit approval required/);
  await assert.rejects(registry.execute({
    name: "repo.write", organizationId: "org-1", projectId: "project-b", principal, arguments: { content: "x" }, approvalGranted: true,
  }), /Project scope not granted/);
});

test("rejects oversized tool output", async () => {
  const registry = new ToolRegistry();
  registry.register({
    name: "repo.large",
    description: "Test output bound",
    capability: "repo:read",
    risk: "low",
    requiresApproval: false,
    timeoutMilliseconds: 1000,
    maxOutputBytes: 8,
    validateInput: (value): value is null => value === null,
    execute: async () => ({ value: "too large" }),
  });
  await assert.rejects(registry.execute({
    name: "repo.large", organizationId: "org-1", projectId: "project-a", principal, arguments: null,
  }), /output exceeded/);
});

test("aborts an in-flight tool when its task is cancelled", async () => {
  const registry = new ToolRegistry();
  let observedSignal: AbortSignal | undefined;
  registry.register({
    name: "repo.wait",
    description: "Wait for cancellation",
    capability: "repo:read",
    risk: "low",
    requiresApproval: false,
    timeoutMilliseconds: 10_000,
    maxOutputBytes: 1024,
    validateInput: (value): value is null => value === null,
    execute: async (_input, signal) => {
      observedSignal = signal;
      return await new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    },
  });
  const cancellation = new AbortController();
  const execution = registry.execute({
    name: "repo.wait", organizationId: "org-1", projectId: "project-a",
    principal, arguments: null, signal: cancellation.signal,
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  cancellation.abort(new Error("operator cancelled task"));
  await assert.rejects(execution, /operator cancelled task/);
  assert.equal(observedSignal?.aborted, true);
});
