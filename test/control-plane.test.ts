import assert from "node:assert/strict";
import { test } from "node:test";
import { createControlPlaneServer } from "../src/control-plane/server.js";
import type { CompanyAgent } from "../src/app.js";

test("control plane requires a strong configured token", () => {
  assert.throws(() => createControlPlaneServer({} as CompanyAgent, { bearerToken: "short", organizationId: "org" }), /at least 32/);
});

test("protects project data with constant-time bearer authentication", async () => {
  const agent = {
    health: async () => ({ status: "ok", database: "reachable", checkedAt: new Date().toISOString() }),
    projects: { list: async () => [{ id: "project-1" }] },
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
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});