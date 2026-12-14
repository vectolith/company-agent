export interface GitHubRepository { full_name: string; private: boolean; default_branch: string; html_url: string; description: string | null; }
export interface GitHubIssue { number: number; title: string; state: string; html_url: string; updated_at: string; pull_request?: unknown; }
export interface GitHubPullRequest { number: number; title: string; state: string; html_url: string; updated_at: string; draft: boolean; head: { ref: string }; base: { ref: string }; }
export interface GitHubFile { path: string; sha: string; content: string; html_url: string; size: number; }
export interface GitHubWorkflowRun { id: number; name: string; status: string; conclusion: string | null; head_sha: string; html_url: string; created_at: string; updated_at: string; }
export interface GitHubCheckRun { id: number; name: string; status: string; conclusion: string | null; head_sha: string; html_url: string; started_at: string | null; completed_at: string | null; }

export interface GitHubClientOptions { token?: string; timeoutMilliseconds?: number; fetchImplementation?: typeof fetch; }

export class GitHubClient {
  private readonly fetcher: typeof fetch;
  private readonly timeout: number;
  constructor(private readonly options: GitHubClientOptions = {}) {
    this.fetcher = options.fetchImplementation ?? fetch;
    this.timeout = Math.max(1_000, Math.min(60_000, options.timeoutMilliseconds ?? 15_000));
  }
  private async request<T>(path: string, signal?: AbortSignal): Promise<T> {
    if (!path.startsWith("/") || path.startsWith("//") || path.includes("..")) throw new Error("Invalid GitHub API path");
    const response = await this.fetcher("https://api.github.com" + path, {
      method: "GET", redirect: "error",
      headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "vectolith-company-agent", ...(this.options.token ? { authorization: "Bearer " + this.options.token } : {}) },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(this.timeout)]) : AbortSignal.timeout(this.timeout),
    });
    if (!response.ok) { const requestId = response.headers.get("x-github-request-id"); throw new Error("GitHub API returned HTTP " + response.status + (requestId ? " (request " + requestId + ")" : "")); }
    return await response.json() as T;
  }
  repository(owner: string, name: string, signal?: AbortSignal): Promise<GitHubRepository> { return this.request("/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name), signal); }
  issues(owner: string, name: string, limit = 30, signal?: AbortSignal): Promise<GitHubIssue[]> { return this.request("/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name) + "/issues?state=all&per_page=" + Math.max(1, Math.min(100, Math.floor(limit))), signal); }
  pullRequests(owner: string, name: string, limit = 30, signal?: AbortSignal): Promise<GitHubPullRequest[]> { return this.request("/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name) + "/pulls?state=all&per_page=" + Math.max(1, Math.min(100, Math.floor(limit))), signal); }
  async workflowRuns(owner: string, name: string, limit = 20, signal?: AbortSignal): Promise<GitHubWorkflowRun[]> {
    const result = await this.request<{ workflow_runs?: GitHubWorkflowRun[] }>("/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name) + "/actions/runs?per_page=" + Math.max(1, Math.min(100, Math.floor(limit))), signal);
    return result.workflow_runs ?? [];
  }
  async checkRuns(owner: string, name: string, ref: string, signal?: AbortSignal): Promise<GitHubCheckRun[]> {
    const result = await this.request<{ check_runs?: GitHubCheckRun[] }>("/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name) + "/commits/" + encodeURIComponent(ref) + "/check-runs?per_page=100", signal);
    return result.check_runs ?? [];
  }
  async file(owner: string, name: string, path: string, ref = "HEAD", signal?: AbortSignal): Promise<GitHubFile> {
    const safePath = path.split("/").map(encodeURIComponent).join("/");
    const result = await this.request<{ type?: string; path?: string; sha?: string; size?: number; content?: string; encoding?: string; html_url?: string }>("/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name) + "/contents/" + safePath + "?ref=" + encodeURIComponent(ref), signal);
    if (result.type !== "file" || result.encoding !== "base64" || typeof result.content !== "string" || typeof result.sha !== "string") throw new Error("GitHub path is not a readable regular file");
    if ((result.size ?? 0) > 100_000) throw new Error("GitHub file exceeds the 100 KiB read limit");
    return { path: result.path ?? path, sha: result.sha, content: Buffer.from(result.content.replace(/\s/g, ""), "base64").toString("utf8"), html_url: result.html_url ?? "", size: result.size ?? 0 };
  }
}

export function parseGitHubRepositoryUrl(value: string): { owner: string; name: string } {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.hostname !== "github.com" || url.username || url.password || url.port) throw new Error("Only canonical HTTPS github.com repository URLs are supported");
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length !== 2 || !/^[A-Za-z0-9_.-]+$/.test(parts[0]!) || !/^[A-Za-z0-9_.-]+$/.test(parts[1]!)) throw new Error("Invalid GitHub repository URL");
  return { owner: parts[0]!, name: parts[1]!.replace(/\.git$/i, "") };
}

