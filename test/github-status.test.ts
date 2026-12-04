import assert from "node:assert/strict";
import { test } from "node:test";
import { GitHubClient } from "../src/integrations/github/client.js";

test("reads GitHub Actions workflow runs and commit check runs", async () => {
  const urls: string[] = [];
  const client = new GitHubClient({ fetchImplementation: async (url) => {
    urls.push(String(url));
    if (String(url).includes("/actions/runs")) return Response.json({ workflow_runs: [{ id: 10, name: "CI", status: "completed", conclusion: "success", head_sha: "abc", html_url: "https://github.com/org/repo/actions/runs/10", created_at: "now", updated_at: "now" }] });
    return Response.json({ check_runs: [{ id: 20, name: "test", status: "completed", conclusion: "success", head_sha: "abc", html_url: "https://github.com/org/repo/runs/20", started_at: null, completed_at: null }] });
  } });
  const runs = await client.workflowRuns("org", "repo", 10);
  const checks = await client.checkRuns("org", "repo", "abc123");
  assert.equal(runs[0]?.conclusion, "success");
  assert.equal(checks[0]?.name, "test");
  assert.ok(urls[0]?.includes("/actions/runs?per_page=10"));
  assert.ok(urls[1]?.includes("/commits/abc123/check-runs?per_page=100"));
});
