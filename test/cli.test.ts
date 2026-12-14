import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";

const token = "c".repeat(48);
async function runCli(args: string[], base: string) {
  const child = spawn(process.execPath, ["--import", "tsx", "bin/company-agent.ts", ...args], {
    cwd: process.cwd(),
    env: { ...process.env, COMPANY_AGENT_URL: base, CONTROL_PLANE_TOKEN: token },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stdout: Buffer[] = [];
  const stderr: Buffer[] = [];
  child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
  child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
  const [code] = await once(child, "close") as [number];
  return { code, stdout: Buffer.concat(stdout).toString(), stderr: Buffer.concat(stderr).toString() };
}

test("CLI status uses the authenticated control plane and prints a concise summary", async () => {
  const server = createServer((request, response) => {
    response.setHeader("content-type", "application/json");
    if (request.headers.authorization !== "Bearer " + token) {
      response.writeHead(401).end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }
    if (request.url === "/health") response.end(JSON.stringify({ status: "ok", database: "reachable", checkedAt: "2026-12-14T00:00:00.000Z" }));
    else if (request.url === "/v1/projects") response.end(JSON.stringify({ projects: [{ id: "p1" }, { id: "p2" }] }));
    else response.writeHead(404).end(JSON.stringify({ error: "Not found" }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    const result = await runCli(["status"], `http://127.0.0.1:${address.port}`);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /Control plane\s+online/);
    assert.match(result.stdout, /Projects\s+2/);
    const json = await runCli(["status", "--json"], `http://127.0.0.1:${address.port}`);
    assert.equal(json.code, 0);
    assert.match(json.stdout, /"projects": 2/);
  } finally {
    server.close();
    await once(server, "close");
  }
});
