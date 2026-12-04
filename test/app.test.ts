import assert from "node:assert/strict";
import { test } from "node:test";
import { createCompanyAgent } from "../src/app.js";

test("composes the application services without connecting until used", async () => {
  let ended = false;
  const pool = {
    end: async () => { ended = true; },
  } as unknown as import("pg").Pool;
  const app = createCompanyAgent(pool);
  assert.ok(app.organizations);
  assert.ok(app.projects);
  assert.ok(app.tasks);
  assert.ok(app.memory);
  assert.ok(app.approvals);
  await app.close();
  assert.equal(ended, true);
});
