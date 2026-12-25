import assert from "node:assert/strict";
import { test } from "node:test";
import { GitHubWriteClient } from "../src/integrations/github/write-client.js";

test("creates a branch, commits bounded file changes and opens a pull request", async () => {
  const calls: Array<{ url: string; method: string; body?: unknown }> = [];
  const client = new GitHubWriteClient("test-token", { fetchImplementation: async (url, init) => {
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ url: String(url), method, body });
    if (String(url).includes("/git/ref/heads/main")) return Response.json({ object: { sha: "base-sha" } });
    if (String(url).includes("/git/ref/heads/agent%2Ftask-1")) return new Response("not found", { status: 404 });
    if (String(url).endsWith("/git/refs") && method === "POST") return Response.json({ ref: "refs/heads/agent/task-1" }, { status: 201 });
    if (String(url).includes("/contents/README.md") && method === "GET") return new Response("not found", { status: 404 });
    if (String(url).includes("/contents/README.md") && method === "PUT") return Response.json({ content: { sha: "file-sha" } });
    if (String(url).endsWith("/pulls") && method === "POST") return Response.json({ number: 42, html_url: "https://github.com/org/repo/pull/42" }, { status: 201 });
    throw new Error("Unexpected request " + method + " " + String(url));
  } });
  const result = await client.createPullRequest({ owner: "org", repository: "repo", base: "main", branch: "agent/task-1", title: "Update README", body: "Reviewed update", changes: [{ path: "README.md", content: "# Updated\n" }] });
  assert.deepEqual(result, { number: 42, url: "https://github.com/org/repo/pull/42", branch: "agent/task-1", base: "main", filesChanged: 1 });
  assert.equal(calls.filter((call) => call.method === "PUT").length, 1);
  assert.equal((calls.find((call) => call.method === "PUT")?.body as { branch: string }).branch, "agent/task-1");
});

test("deletes the newly-created branch when pull request creation fails", async () => {
  const methods: string[] = [];
  const client = new GitHubWriteClient("test-token", { fetchImplementation: async (url, init) => {
    const method = init?.method ?? "GET"; methods.push(method);
    if (String(url).includes("/git/ref/heads/main")) return Response.json({ object: { sha: "base-sha" } });
    if (String(url).includes("/git/ref/heads/agent%2Ftask-2")) return new Response("not found", { status: 404 });
    if (String(url).endsWith("/git/refs") && method === "POST") return Response.json({ ref: "refs/heads/agent/task-2" }, { status: 201 });
    if (String(url).includes("/contents/file.txt") && method === "GET") return new Response("not found", { status: 404 });
    if (String(url).includes("/contents/file.txt") && method === "PUT") return Response.json({ content: { sha: "file-sha" } });
    if (String(url).endsWith("/pulls") && method === "POST") return new Response("forbidden", { status: 403 });
    if (String(url).includes("/git/refs/heads/agent%2Ftask-2") && method === "DELETE") return new Response(null, { status: 204 });
    throw new Error("Unexpected request " + method + " " + String(url));
  } });
  await assert.rejects(client.createPullRequest({ owner: "org", repository: "repo", base: "main", branch: "agent/task-2", title: "Add file", body: "", changes: [{ path: "file.txt", content: "data" }] }), /HTTP 403/);
  assert.equal(methods.at(-1), "DELETE");
});

test("returns an existing matching pull request after an uncertain retry", async () => {
  let pullLookup = false;
  const client = new GitHubWriteClient("test-token", { fetchImplementation: async (url) => {
    if (String(url).includes("/git/ref/heads/main")) return Response.json({ object: { sha: "base-sha" } });
    if (String(url).includes("/git/ref/heads/agent%2Ftask-3")) return Response.json({ object: { sha: "branch-sha" } });
    if (String(url).includes("/compare/main...agent%2Ftask-3")) return Response.json({ status: "ahead", files: [{ filename: "file.txt" }] });
    if (String(url).includes("/pulls?")) {
      pullLookup = true;
      return Response.json([{ number: 77, html_url: "https://github.com/org/repo/pull/77", title: "Retry-safe PR", body: "", head: { ref: "agent/task-3" }, base: { ref: "main" } }]);
    }
    if (String(url).includes("/pulls/77/files?")) return Response.json([{ filename: "file.txt" }]);
    if (String(url).includes("/contents/file.txt?ref=")) return Response.json({ type: "file", encoding: "base64", content: Buffer.from("data", "utf8").toString("base64").replace(/.{4}/g, "$&\n") });
    throw new Error("Unexpected request " + String(url));
  } });
  const result = await client.createPullRequest({ owner: "org", repository: "repo", base: "main", branch: "agent/task-3", title: "Retry-safe PR", body: "", changes: [{ path: "file.txt", content: "data" }] });
  assert.equal(pullLookup, true);
  assert.equal(result.number, 77);
});

test("preserves branch after an ambiguous network failure for safe retry", async () => {
  const methods: string[] = [];
  const client = new GitHubWriteClient("test-token", { fetchImplementation: async (url, init) => {
    const method = init?.method ?? "GET";
    methods.push(method);
    if (String(url).includes("/git/ref/heads/main")) return Response.json({ object: { sha: "base-sha" } });
    if (String(url).includes("/git/ref/heads/agent%2Ftask-4")) return new Response("not found", { status: 404 });
    if (String(url).endsWith("/git/refs") && method === "POST") return Response.json({ ref: "refs/heads/agent/task-4" }, { status: 201 });
    if (String(url).includes("/contents/file.txt") && method === "GET") return new Response("not found", { status: 404 });
    if (String(url).includes("/contents/file.txt") && method === "PUT") return Response.json({ content: { sha: "file-sha" } });
    if (String(url).endsWith("/pulls") && method === "POST") throw new Error("fetch failed");
    throw new Error("Unexpected request " + method + " " + String(url));
  } });
  await assert.rejects(client.createPullRequest({ owner: "org", repository: "repo", base: "main", branch: "agent/task-4", title: "Ambiguous result", body: "", changes: [{ path: "file.txt", content: "data" }] }), /fetch failed/);
  assert.equal(methods.includes("DELETE"), false);
});


test("propagates task cancellation to an in-flight GitHub API request", async () => {
  const cancellation = new AbortController();
  let observedSignal: AbortSignal | undefined;
  let calls = 0;
  const client = new GitHubWriteClient("test-token", { fetchImplementation: async (url, init) => {
    calls += 1;
    if (String(url).includes("/git/ref/heads/main")) return Response.json({ object: { sha: "base-sha" } });
    observedSignal = init?.signal as AbortSignal;
    return await new Promise<Response>((_resolve, reject) => {
      observedSignal?.addEventListener("abort", () => reject(observedSignal?.reason), { once: true });
    });
  } });
  const operation = client.createPullRequest({
    owner: "org", repository: "repo", base: "main", branch: "agent/task-cancel",
    title: "Cancel safely", body: "", changes: [{ path: "file.txt", content: "data" }],
    signal: cancellation.signal,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  cancellation.abort(new Error("operator cancelled task"));
  await assert.rejects(operation, /operator cancelled task/);
  assert.equal(calls, 2);
  assert.equal(observedSignal?.aborted, true);
});


test("refuses to treat an existing pull request with different file content as recovered success", async () => {
  const client = new GitHubWriteClient("test-token", { fetchImplementation: async (url) => {
    if (String(url).includes("/git/ref/heads/main")) return Response.json({ object: { sha: "base-sha" } });
    if (String(url).includes("/git/ref/heads/agent%2Ftask-mismatch")) return Response.json({ object: { sha: "branch-sha" } });
    if (String(url).includes("/compare/main...agent%2Ftask-mismatch")) return Response.json({ status: "ahead", files: [{ filename: "file.txt" }] });
    if (String(url).includes("/pulls?")) return Response.json([{
      number: 78, html_url: "https://github.com/org/repo/pull/78", title: "Exact retry",
      body: "", head: { ref: "agent/task-mismatch" }, base: { ref: "main" },
    }]);
    if (String(url).includes("/pulls/78/files?")) return Response.json([{ filename: "file.txt" }]);
    if (String(url).includes("/contents/file.txt?ref=")) return Response.json({
      type: "file", encoding: "base64", content: Buffer.from("different", "utf8").toString("base64"),
    });
    throw new Error("Unexpected request " + String(url));
  } });
  await assert.rejects(client.createPullRequest({
    owner: "org", repository: "repo", base: "main", branch: "agent/task-mismatch",
    title: "Exact retry", body: "", changes: [{ path: "file.txt", content: "approved" }],
  }), /differs from the approved operation/);
});


test("recovers an interrupted write when the existing branch exactly matches the approved changes", async () => {
  const methods: string[] = [];
  const client = new GitHubWriteClient("test-token", { fetchImplementation: async (url, init) => {
    const method = init?.method ?? "GET";
    methods.push(method);
    if (String(url).includes("/git/ref/heads/main")) return Response.json({ object: { sha: "base-sha" } });
    if (String(url).includes("/git/ref/heads/agent%2Ftask-recover")) return Response.json({ object: { sha: "branch-sha" } });
    if (String(url).includes("/compare/main...agent%2Ftask-recover")) return Response.json({
      status: "ahead", files: [{ filename: "file.txt" }],
    });
    if (String(url).includes("/contents/file.txt?ref=")) return Response.json({
      type: "file", encoding: "base64", content: Buffer.from("approved", "utf8").toString("base64"),
    });
    if (String(url).includes("/pulls?")) return Response.json([]);
    if (String(url).endsWith("/pulls") && method === "POST") return Response.json({
      number: 91, html_url: "https://github.com/org/repo/pull/91",
    }, { status: 201 });
    throw new Error("Unexpected request " + method + " " + String(url));
  } });
  const result = await client.createPullRequest({
    owner: "org", repository: "repo", base: "main", branch: "agent/task-recover",
    title: "Recover operation", body: "Approved", changes: [{ path: "file.txt", content: "approved" }],
  });
  assert.equal(result.number, 91);
  assert.equal(methods.filter((method) => method === "PUT").length, 0);
  assert.equal(methods.filter((method) => method === "POST").length, 1);
});

test("refuses recovery when an existing branch contains extra changed files", async () => {
  const client = new GitHubWriteClient("test-token", { fetchImplementation: async (url) => {
    if (String(url).includes("/git/ref/heads/main")) return Response.json({ object: { sha: "base-sha" } });
    if (String(url).includes("/git/ref/heads/agent%2Ftask-extra")) return Response.json({ object: { sha: "branch-sha" } });
    if (String(url).includes("/compare/main...agent%2Ftask-extra")) return Response.json({
      status: "ahead", files: [{ filename: "file.txt" }, { filename: "unexpected.txt" }],
    });
    throw new Error("Unexpected request " + String(url));
  } });
  await assert.rejects(client.createPullRequest({
    owner: "org", repository: "repo", base: "main", branch: "agent/task-extra",
    title: "Recover operation", body: "", changes: [{ path: "file.txt", content: "approved" }],
  }), /file set does not match/);
});
