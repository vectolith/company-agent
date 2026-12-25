export interface GitHubFileChange {
  path: string;
  content: string;
  message?: string;
}

export interface CreatePullRequestInput {
  owner: string;
  repository: string;
  base: string;
  branch: string;
  title: string;
  body: string;
  changes: GitHubFileChange[];
  signal?: AbortSignal;
}

interface GitHubRefResponse { object?: { sha?: string }; }
interface GitHubContentResponse { sha?: string; type?: string; }
interface GitHubPullRequestResponse { number?: number; html_url?: string; title?: string; body?: string | null; head?: { ref?: string }; base?: { ref?: string }; }
interface GitHubPullRequestFile { filename?: string; }
interface GitHubContentsResponse { type?: string; encoding?: string; content?: string; }

export class GitHubWriteClient {
  private readonly fetcher: typeof fetch;
  private readonly timeout: number;

  constructor(private readonly token: string, options: { fetchImplementation?: typeof fetch; timeoutMilliseconds?: number } = {}) {
    if (!token.trim()) throw new Error("A GitHub write token is required");
    this.fetcher = options.fetchImplementation ?? fetch;
    this.timeout = Math.max(1_000, Math.min(30_000, options.timeoutMilliseconds ?? 10_000));
  }

  private async request<T>(path: string, method = "GET", body?: unknown, allowNotFound = false, signal?: AbortSignal): Promise<T | null> {
    if (!path.startsWith("/repos/") || path.startsWith("//") || /\/\.\.(\/|$)/.test(path)) throw new Error("Invalid GitHub API path");
    if (signal?.aborted) throw signal.reason ?? new Error("GitHub operation cancelled");
    const timeoutSignal = AbortSignal.timeout(this.timeout);
    const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
    const response = await this.fetcher("https://api.github.com" + path, {
      method,
      redirect: "error",
      headers: {
        accept: "application/vnd.github+json",
        "content-type": "application/json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "vectolith-company-agent",
        authorization: "Bearer " + this.token,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: requestSignal,
    });
    if (allowNotFound && response.status === 404) return null;
    if (!response.ok) {
      const requestId = response.headers.get("x-github-request-id");
      throw new Error("GitHub write API returned HTTP " + response.status + (requestId ? " (request " + requestId + ")" : ""));
    }
    if (response.status === 204) return {} as T;
    return await response.json() as T;
  }

  private async verifyExistingPullRequest(root: string, pull: GitHubPullRequestResponse, input: CreatePullRequestInput): Promise<void> {
    if (typeof pull.number !== "number" || pull.title !== input.title || (pull.body ?? "") !== input.body) {
      throw new Error("Existing pull request metadata does not match the approved operation");
    }
    const files = await this.request<GitHubPullRequestFile[]>(root + "/pulls/" + pull.number + "/files?per_page=100", "GET", undefined, false, input.signal);
    const expectedPaths = input.changes.map((change) => change.path).sort();
    const actualPaths = (files ?? []).map((file) => file.filename).filter((name): name is string => typeof name === "string").sort();
    if (actualPaths.length !== expectedPaths.length || actualPaths.some((path, index) => path !== expectedPaths[index])) {
      throw new Error("Existing pull request file set does not match the approved operation");
    }
    for (const change of input.changes) {
      const path = change.path.split("/").map(encodeURIComponent).join("/");
      const file = await this.request<GitHubContentsResponse>(root + "/contents/" + path + "?ref=" + encodeURIComponent(input.branch), "GET", undefined, false, input.signal);
      if (file?.type !== "file" || file.encoding !== "base64" || typeof file.content !== "string") {
        throw new Error("Unable to verify existing pull request file content: " + change.path);
      }
      const actual = Buffer.from(file.content.replace(/\s/g, ""), "base64").toString("utf8");
      if (actual !== change.content) throw new Error("Existing pull request content differs from the approved operation: " + change.path);
    }
  }

  async createPullRequest(input: CreatePullRequestInput): Promise<{ number: number; url: string; branch: string; base: string; filesChanged: number }> {
    const root = "/repos/" + encodeURIComponent(input.owner) + "/" + encodeURIComponent(input.repository);
    const signal = input.signal;
    const baseRef = await this.request<GitHubRefResponse>(root + "/git/ref/heads/" + encodeURIComponent(input.base), "GET", undefined, false, signal);
    const baseSha = baseRef?.object?.sha;
    if (!baseSha) throw new Error("Base branch reference returned no commit SHA");
    const existingBranch = await this.request<GitHubRefResponse>(root + "/git/ref/heads/" + encodeURIComponent(input.branch), "GET", undefined, true, signal);
    if (existingBranch) {
      const comparison = await this.request<{ status?: string; files?: Array<{ filename?: string }> }>(
        root + "/compare/" + encodeURIComponent(input.base) + "..." + encodeURIComponent(input.branch),
        "GET", undefined, false, signal,
      );
      if (!comparison || !["ahead", "identical"].includes(comparison.status ?? "")) {
        throw new Error("Existing branch cannot be proven to contain only the approved operation");
      }
      const expectedPaths = input.changes.map((change) => change.path).sort();
      const actualPaths = (comparison.files ?? []).map((file) => file.filename).filter((name): name is string => typeof name === "string").sort();
      if (actualPaths.length !== expectedPaths.length || actualPaths.some((path, index) => path !== expectedPaths[index])) {
        throw new Error("Existing branch file set does not match the approved operation");
      }
      for (const change of input.changes) {
        const contentPath = change.path.split("/").map(encodeURIComponent).join("/");
        const file = await this.request<GitHubContentsResponse>(root + "/contents/" + contentPath + "?ref=" + encodeURIComponent(input.branch), "GET", undefined, false, signal);
        if (file?.type !== "file" || file.encoding !== "base64" || typeof file.content !== "string") {
          throw new Error("Unable to verify existing branch file content: " + change.path);
        }
        const actual = Buffer.from(file.content.replace(/\s/g, ""), "base64").toString("utf8");
        if (actual !== change.content) throw new Error("Existing branch content differs from the approved operation: " + change.path);
      }
      const existingPulls = await this.request<GitHubPullRequestResponse[]>(root + "/pulls?state=open&head=" + encodeURIComponent(input.owner + ":" + input.branch) + "&base=" + encodeURIComponent(input.base) + "&per_page=100", "GET", undefined, false, signal);
      const existingPull = existingPulls?.find((pull) => pull.head?.ref === input.branch && pull.base?.ref === input.base && typeof pull.number === "number" && typeof pull.html_url === "string");
      if (existingPull?.number && existingPull.html_url) {
        await this.verifyExistingPullRequest(root, existingPull, input);
        return { number: existingPull.number, url: existingPull.html_url, branch: input.branch, base: input.base, filesChanged: input.changes.length };
      }
      const recovered = await this.request<GitHubPullRequestResponse>(root + "/pulls", "POST", {
        title: input.title, body: input.body, head: input.branch, base: input.base,
      }, false, signal);
      if (!recovered?.html_url || typeof recovered.number !== "number") throw new Error("GitHub did not return a recovered pull request URL and number");
      return { number: recovered.number, url: recovered.html_url, branch: input.branch, base: input.base, filesChanged: input.changes.length };
    }
    await this.request(root + "/git/refs", "POST", { ref: "refs/heads/" + input.branch, sha: baseSha }, false, signal);
    let pullRequestCreated = false;
    try {
      for (const change of input.changes) {
        if (signal?.aborted) throw signal.reason ?? new Error("GitHub operation cancelled");
        const contentPath = change.path.split("/").map(encodeURIComponent).join("/");
        const existing = await this.request<GitHubContentResponse>(root + "/contents/" + contentPath + "?ref=" + encodeURIComponent(input.branch), "GET", undefined, true, signal);
        if (existing && existing.type !== "file") throw new Error("Only regular files can be updated");
        await this.request(root + "/contents/" + contentPath, "PUT", {
          message: change.message ?? "Update " + change.path,
          content: Buffer.from(change.content, "utf8").toString("base64"),
          branch: input.branch,
          ...(existing?.sha ? { sha: existing.sha } : {}),
        }, false, signal);
      }
      if (signal?.aborted) throw signal.reason ?? new Error("GitHub operation cancelled");
      const pr = await this.request<GitHubPullRequestResponse>(root + "/pulls", "POST", {
        title: input.title,
        body: input.body,
        head: input.branch,
        base: input.base,
      }, false, signal);
      if (!pr?.html_url || typeof pr.number !== "number") throw new Error("GitHub did not return a pull request URL and number");
      pullRequestCreated = true;
      return { number: pr.number, url: pr.html_url, branch: input.branch, base: input.base, filesChanged: input.changes.length };
    } catch (error) {
      const status = error instanceof Error ? /HTTP (\d{3})/.exec(error.message)?.[1] : undefined;
      const statusCode = status ? Number(status) : 0;
      const safeToCompensate = statusCode >= 400 && statusCode < 500 && ![408, 409, 429].includes(statusCode);
      if (!pullRequestCreated && safeToCompensate && !signal?.aborted) {
        try { await this.request(root + "/git/refs/heads/" + encodeURIComponent(input.branch), "DELETE"); } catch { /* preserve original error; branch cleanup is best effort */ }
      }
      throw error;
    }
  }
}
