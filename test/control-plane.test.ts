import assert from "node:assert/strict";
import { test } from "node:test";
import { createControlPlaneServer } from "../src/control-plane/server.js";
import type { CompanyAgent } from "../src/app.js";

test("control plane requires a strong configured token", () => {
  assert.throws(() => createControlPlaneServer({} as CompanyAgent, { bearerToken: "short", organizationId: "org" }), /at least 32/);
});

test("protects project data with constant-time bearer authentication", async () => {
  let taskStatus = "queued";
  const taskId = "123e4567-e89b-42d3-a456-426614174002";
  const agent = {
    health: async () => ({ status: "ok", database: "reachable", checkedAt: new Date().toISOString() }),
    projects: { list: async () => [{ id: "project-1" }], register: async (input: unknown) => ({ id: "123e4567-e89b-42d3-a456-426614174000", ...input as object }), get: async () => ({ id: "123e4567-e89b-42d3-a456-426614174000" }) },
    tasks: { list: async () => [], get: async (_projectId: string, taskId: string) => ({ id: taskId, status: taskStatus }), transition: async (input: { to: string }) => { taskStatus = input.to; return { id: "123e4567-e89b-42d3-a456-426614174002", status: taskStatus }; }, getDetails: async (_projectId: string, taskId: string) => ({ task: { id: taskId }, output: { result: "verified" } }), create: async (input: unknown) => ({ id: "task-1", ...input as object }) },
    approvals: { listPending: async () => [{ id: "123e4567-e89b-42d3-a456-426614174001", taskId }], decide: async (input: { decision: string }) => { if (input.decision === "rejected") taskStatus = "cancelled"; return input; } },
        memory: { recall: async () => [{ id: "memory-1" }], remember: async (input: unknown) => ({ id: "memory-2", ...input as object }) },
        workers: { cancelRunning: async () => false },
      } as unknown as CompanyAgent;
  const token = "a".repeat(48);
  const server = createControlPlaneServer(agent, { bearerToken: token, organizationId: "org-1" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = "http://127.0.0.1:" + address.port;
    const denied = await fetch(base + "/v1/projects");
    assert.equal(denied.status, 401);
    const allowed = await fetch(base + "/v1/projects", { headers: { authorization: "Bearer " + token } });
    assert.equal(allowed.status, 200);
    assert.deepEqual(await allowed.json(), { projects: [{ id: "project-1" }] });
    const health = await fetch(base + "/health");
    assert.equal(health.status, 200);
    const dashboard = await fetch(base + "/");
    assert.equal(dashboard.status, 200);
    assert.match(dashboard.headers.get("content-type") ?? "", /text\/html/);
    assert.match(await dashboard.text(), /VECTOLITH.*Company Agent/);
    const headers = { authorization: "Bearer " + token, "content-type": "application/json" };
    const companyMemory = await fetch(base + "/v1/memory", { headers: { authorization: "Bearer " + token } });
    assert.equal(companyMemory.status, 200);
    const companyMemoryWrite = await fetch(base + "/v1/memory", { method: "POST", headers, body: JSON.stringify({ recordType: "decision", content: "Use PostgreSQL" }) });
    assert.equal(companyMemoryWrite.status, 201);
    const projectCreate = await fetch(base + "/v1/projects", { method: "POST", headers, body: JSON.stringify({ name: "Vectolith Core", repositoryUrls: ["https://github.com/vectolith/company-agent"] }) });
    assert.equal(projectCreate.status, 201);
    const projectId = "123e4567-e89b-42d3-a456-426614174000";
    const projectMemory = await fetch(base + "/v1/projects/" + projectId + "/memory", { method: "POST", headers, body: JSON.stringify({ recordType: "fact", content: "This project uses TypeScript" }) });
    assert.equal(projectMemory.status, 201);
    const projectMemoryRead = await fetch(base + "/v1/projects/" + projectId + "/memory", { headers: { authorization: "Bearer " + token } });
    assert.equal(projectMemoryRead.status, 200);
    const created = await fetch(base + "/v1/projects/" + projectId + "/tasks", { method: "POST", headers: { ...headers, "idempotency-key": "task-once" }, body: JSON.stringify({ title: "Review repository", objective: "Inspect open issues" }) });
    assert.equal(created.status, 202);
    const cancelled = await fetch(base + "/v1/projects/" + projectId + "/tasks/" + taskId + "/cancel", { method: "POST", headers });
    assert.equal(cancelled.status, 200);
    assert.equal((await cancelled.json() as { task: { status: string } }).task.status, "cancelled");
    taskStatus = "awaiting_approval";
    const cancelledApproval = await fetch(base + "/v1/projects/" + projectId + "/tasks/" + taskId + "/cancel", { method: "POST", headers });
    assert.equal(cancelledApproval.status, 200);
    assert.equal((await cancelledApproval.json() as { approval: { decision: string } }).approval.decision, "rejected");
    taskStatus = "running";
    const runningCancel = await fetch(base + "/v1/projects/" + projectId + "/tasks/" + taskId + "/cancel", { method: "POST", headers });
    assert.equal(runningCancel.status, 409);
    taskStatus = "queued";
    const taskDetails = await fetch(base + "/v1/projects/" + projectId + "/tasks/123e4567-e89b-42d3-a456-426614174002", { headers: { authorization: "Bearer " + token } });
    assert.equal(taskDetails.status, 200);
    assert.deepEqual(await taskDetails.json(), { task: { task: { id: "123e4567-e89b-42d3-a456-426614174002" }, output: { result: "verified" } } });
    assert.equal((await created.json() as { task: { id: string } }).task.id, "task-1");
    const approvals = await fetch(base + "/v1/projects/" + projectId + "/approvals", { headers: { authorization: "Bearer " + token } });
    assert.equal(approvals.status, 200);
    const decision = await fetch(base + "/v1/projects/" + projectId + "/approvals/123e4567-e89b-42d3-a456-426614174001", { method: "POST", headers, body: JSON.stringify({ decision: "approved" }) });
    assert.equal(decision.status, 200);
    const invalid = await fetch(base + "/v1/projects/" + projectId + "/tasks", { method: "POST", headers, body: JSON.stringify({ title: "" }) });
    assert.equal(invalid.status, 400);
    for (let attempt = 0; attempt < 10; attempt += 1) assert.equal((await fetch(base + "/v1/projects", { headers: { authorization: "Bearer wrong" } })).status, 401);
    assert.equal((await fetch(base + "/v1/projects", { headers: { authorization: "Bearer wrong" } })).status, 429);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});