import assert from "node:assert/strict";
import { test } from "node:test";
import { ToolRegistry } from "../src/execution/tool-registry.js";
import { GitHubWriteClient } from "../src/integrations/github/write-client.js";
import { registerGitHubWriteTools } from "../src/integrations/github/write-tools.js";
import type { ProjectService } from "../src/registry/project-service.js";

test("GitHub PR tool is project-scoped and requires explicit approval", async () => {
  const repositoryUrl = "https://github.com/org/repo";
  let projectLookup = 0;
  const projects = { get: async () => { projectLookup += 1; return { repositoryUrls: [repositoryUrl] }; } } as unknown as ProjectService;
  const client = new GitHubWriteClient("test-token", { fetchImplementation: async (url, init) => {
    const method = init?.method ?? "GET";
    if (String(url).includes("/git/ref/heads/main")) return Response.json({ object: { sha: "base-sha" } });
    if (String(url).includes("/git/ref/heads/agent%2Ftask-1")) return new Response("not found", { status: 404 });
    if (String(url).endsWith("/git/refs") && method === "POST") return Response.json({ ref: "refs/heads/agent/task-1" }, { status: 201 });
    if (String(url).includes("/contents/README.md") && method === "GET") return new Response("not found", { status: 404 });
    if (String(url).includes("/contents/README.md") && method === "PUT") return Response.json({ content: { sha: "file-sha" } });
    if (String(url).endsWith("/pulls") && method === "POST") return Response.json({ number: 9, html_url: "https://github.com/org/repo/pull/9" }, { status: 201 });
    throw new Error("Unexpected request " + method + " " + String(url));
  } });
  const registry = new ToolRegistry();
  registerGitHubWriteTools({ registry, projects, client });
  const principal = { subjectId: "worker", projectIds: new Set(["project-1"]), capabilities: new Set(["github:write"]) };
  const args = { repositoryUrl, base: "main", branch: "agent/task-1", title: "Update README", body: "Change", changes: [{ path: "README.md", content: "# New" }] };
  const request = { name: "github.pull_request.create", organizationId: "org-1", projectId: "project-1", taskId: "task-1", principal, arguments: args };
  await assert.rejects(registry.execute(request), /Explicit approval required/);
  await assert.rejects(registry.execute({ ...request, taskId: "another-task", approvalGranted: true }), /uniquely bound to the executing task ID/);
  const result = await registry.execute({ ...request, approvalGranted: true });
  assert.equal(result.output && (result.output as { number: number }).number, 9);
  assert.equal(projectLookup, 2);
});

test("rejects unsafe file paths before calling GitHub", async () => {
  const registry = new ToolRegistry();
  const projects = { get: async () => ({ repositoryUrls: ["https://github.com/org/repo"] }) } as unknown as ProjectService;
  const client = new GitHubWriteClient("test-token", { fetchImplementation: async () => { throw new Error("GitHub must not be called"); } });
  registerGitHubWriteTools({ registry, projects, client });
  const principal = { subjectId: "worker", projectIds: new Set(["project-1"]), capabilities: new Set(["github:write"]) };
  await assert.rejects(registry.execute({ name: "github.pull_request.create", organizationId: "org-1", projectId: "project-1", taskId: "task-1", principal, approvalGranted: true, arguments: { repositoryUrl: "https://github.com/org/repo", base: "main", branch: "agent/task", title: "Bad path", body: "", changes: [{ path: "../secrets.txt", content: "bad" }] } }), /schema validation/);
  await assert.rejects(registry.execute({ name: "github.pull_request.create", organizationId: "org-1", projectId: "project-1", taskId: "task-1", principal, approvalGranted: true, arguments: { repositoryUrl: "https://github.com/org/repo", base: "main", branch: "agent/task", title: "Secret file", body: "", changes: [{ path: ".env.production", content: "TOKEN=secret" }] } }), /schema validation/);
});
