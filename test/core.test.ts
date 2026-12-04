import test from "node:test";
import assert from "node:assert/strict";
import { authorize } from "../src/policy/authorization.js";
import { canTransition, transition } from "../src/execution/state-machine.js";

test("task state machine allows retry after failure", () => {
  assert.equal(canTransition("failed", "queued"), true);
  assert.equal(transition("failed", "queued"), "queued");
});

test("task state machine rejects terminal success mutation", () => {
  assert.equal(canTransition("succeeded", "queued"), false);
  assert.throws(() => transition("succeeded", "queued"));
});

test("authorization denies projects outside principal scope", () => {
  const result = authorize({
    subjectId: "agent",
    projectIds: new Set(["project-a"]),
    capabilities: new Set(["repo.read"]),
  }, {
    projectId: "project-b",
    capability: "repo.read",
    risk: "low",
    requiresApproval: false,
  });
  assert.equal(result.allowed, false);
});

test("authorization requires approval for gated actions", () => {
  const principal = {
    subjectId: "agent",
    projectIds: new Set(["project-a"]),
    capabilities: new Set(["repo.write"]),
  };
  const request = {
    projectId: "project-a",
    capability: "repo.write",
    risk: "high" as const,
    requiresApproval: true,
  };
  assert.equal(authorize(principal, request).allowed, false);
  assert.equal(authorize(principal, request, true).allowed, true);
});
