import assert from "node:assert/strict";
import { test } from "node:test";
import { ToolRegistry } from "../src/execution/tool-registry.js";
import { GitHubClient } from "../src/integrations/github/client.js";
import { registerGitHubReadTools } from "../src/integrations/github/project-tools.js";
import type { ProjectService } from "../src/registry/project-service.js";

test("reads a registered repository file with bounded base64 decoding", async () => {
  const repositoryUrl = "https://github.com/org/repo";
  let requested = "";
  const client = new GitHubClient({ fetchImplementation: async (url) => {
    requested = String(url);
    return Response.json({ type: "file", encoding: "base64", path: "README.md", sha: "file-sha", size: 9, content: Buffer.from("# Vectolith", "utf8").toString("base64"), html_url: "https://github.com/org/repo/blob/main/README.md" });
  } });
  const projects = { get: async () => ({ repositoryUrls: [repositoryUrl] }) } as unknown as ProjectService;
  const registry = new ToolRegistry();
  registerGitHubReadTools({ registry, projects, client });
  const principal = { subjectId: "worker", projectIds: new Set(["project-1"]), capabilities: new Set(["github:read"]) };
  const result = await registry.execute({ name: "github.file.read", organizationId: "org-1", projectId: "project-1", principal, arguments: { repositoryUrl, path: "README.md", ref: "main" } });
  assert.equal((result.output as { content: string }).content, "# Vectolith");
  assert.ok(requested.includes("/contents/README.md?ref=main"));
});

test("rejects traversal paths before making GitHub requests", async () => {
  const repositoryUrl = "https://github.com/org/repo";
  const client = new GitHubClient({ fetchImplementation: async () => { throw new Error("must not call GitHub"); } });
  const projects = { get: async () => ({ repositoryUrls: [repositoryUrl] }) } as unknown as ProjectService;
  const registry = new ToolRegistry();
  registerGitHubReadTools({ registry, projects, client });
  const principal = { subjectId: "worker", projectIds: new Set(["project-1"]), capabilities: new Set(["github:read"]) };
  await assert.rejects(registry.execute({ name: "github.file.read", organizationId: "org-1", projectId: "project-1", principal, arguments: { repositoryUrl, path: "../secret.txt" } }), /schema validation/);
  await assert.rejects(registry.execute({ name: "github.file.read", organizationId: "org-1", projectId: "project-1", principal, arguments: { repositoryUrl, path: ".env.production" } }), /schema validation/);
});
