import assert from "node:assert/strict";
import { test } from "node:test";
import { GitHubClient, parseGitHubRepositoryUrl } from "../src/integrations/github/client.js";
import { registerGitHubReadTools } from "../src/integrations/github/project-tools.js";
import { ToolRegistry } from "../src/execution/tool-registry.js";
import type { ProjectService } from "../src/registry/project-service.js";

test("accepts only canonical GitHub repository URLs", () => {
  assert.deepEqual(parseGitHubRepositoryUrl("https://github.com/vectolith/company-agent.git"), { owner: "vectolith", name: "company-agent" });
  assert.throws(() => parseGitHubRepositoryUrl("https://github.com.evil.test/org/repo"), /canonical HTTPS/);
  assert.throws(() => parseGitHubRepositoryUrl("https://github.com/org/repo/extra"), /Invalid GitHub/);
});

test("GitHub client uses fixed API origin and authenticated read-only requests", async () => {
  let requested = "";
  const client = new GitHubClient({ token: "test-token", fetchImplementation: async (url, init) => {
    requested = String(url);
    assert.equal(init?.method, "GET");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-token");
    return new Response(JSON.stringify({ full_name: "org/repo" }), { status: 200, headers: { "content-type": "application/json" } });
  } });
  const result = await client.repository("org", "repo");
  assert.equal(result.full_name, "org/repo");
  assert.equal(requested, "https://api.github.com/repos/org/repo");
});

test("GitHub tools reject repositories not registered to the selected project", async () => {
  const registry = new ToolRegistry();
  const projects = { get: async () => ({ repositoryUrls: ["https://github.com/org/allowed"] }) } as unknown as ProjectService;
  const client = new GitHubClient({ fetchImplementation: async () => new Response("{}", { status: 200 }) });
  registerGitHubReadTools({ registry, projects, client });
  const principal = { subjectId: "operator", projectIds: new Set(["p1"]), capabilities: new Set(["github:read"]) };
  await assert.rejects(registry.execute({ name: "github.repository.read", organizationId: "o1", projectId: "p1", principal, arguments: { repositoryUrl: "https://github.com/org/other" } }), /not registered to this project/);
});