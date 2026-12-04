import type { ProjectService } from "../../registry/project-service.js";
import type { ToolRegistry } from "../../execution/tool-registry.js";

export interface GitHubRepository { full_name: string; private: boolean; default_branch: string; html_url: string; description: string | null; }
export interface GitHubIssue { number: number; title: string; state: string; html_url: string; updated_at: string; pull_request?: unknown; }
export interface GitHubPullRequest { number: number; title: string; state: string; html_url: string; updated_at: string; draft: boolean; head: { ref: string }; base: { ref: string }; }

export interface GitHubClientOptions { token?: string; timeoutMilliseconds?: number; fetchImplementation?: typeof fetch; }

export class GitHubClient {
  private readonly fetcher: typeof fetch;
  private readonly timeout: number;
  constructor(private readonly options: GitHubClientOptions = {}) {
    this.fetcher = options.fetchImplementation ?? fetch;
    this.timeout = Math.max(1_000, Math.min(60_000, options.timeoutMilliseconds ?? 15_000));
  }
  private async request<T>(path: string): Promise<T> {
    if (!path.startsWith("/") || path.startsWith("//") || path.includes("..")) throw new Error("Invalid GitHub API path");
    const response = await this.fetcher("https://api.github.com" + path, {
      method: "GET", redirect: "error",
      headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "vectolith-company-agent", ...(this.options.token ? { authorization: "Bearer " + this.options.token } : {}) },
      signal: AbortSignal.timeout(this.timeout),
    });
    if (!response.ok) { const requestId = response.headers.get("x-github-request-id"); throw new Error("GitHub API returned HTTP " + response.status + (requestId ? " (request " + requestId + ")" : "")); }
    return await response.json() as T;
  }
  repository(owner: string, name: string): Promise<GitHubRepository> { return this.request("/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name)); }
  issues(owner: string, name: string, limit = 30): Promise<GitHubIssue[]> { return this.request("/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name) + "/issues?state=all&per_page=" + Math.max(1, Math.min(100, Math.floor(limit)))); }
  pullRequests(owner: string, name: string, limit = 30): Promise<GitHubPullRequest[]> { return this.request("/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name) + "/pulls?state=all&per_page=" + Math.max(1, Math.min(100, Math.floor(limit)))); }
}

export function parseGitHubRepositoryUrl(value: string): { owner: string; name: string } {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.hostname !== "github.com" || url.username || url.password || url.port) throw new Error("Only canonical HTTPS github.com repository URLs are supported");
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length !== 2 || !/^[A-Za-z0-9_.-]+$/.test(parts[0]!) || !/^[A-Za-z0-9_.-]+$/.test(parts[1]!)) throw new Error("Invalid GitHub repository URL");
  return { owner: parts[0]!, name: parts[1]!.replace(/\.git$/i, "") };
}

interface RepositoryInput { repositoryUrl: string; limit?: number; }
function validateRepositoryInput(value: unknown): value is RepositoryInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return typeof item.repositoryUrl === "string" && (item.limit === undefined || (typeof item.limit === "number" && Number.isInteger(item.limit) && item.limit >= 1 && item.limit <= 100));
}

export function registerGitHubReadTools(input: { registry: ToolRegistry; projects: ProjectService; client: GitHubClient }): void {
  const makeTool = (name: string, description: string, fetchData: (owner: string, repo: string, limit: number) => Promise<unknown>) => input.registry.register({
    name, description, capability: "github:read", risk: "low", requiresApproval: false, timeoutMilliseconds: 20_000, maxOutputBytes: 128_000, validateInput: validateRepositoryInput,
    execute: async (args, signal, context) => {
      if (signal.aborted) throw signal.reason;
      const project = await input.projects.get(context.organizationId, context.projectId);
      if (!project || !project.repositoryUrls.includes(args.repositoryUrl)) throw new Error("Repository is not registered to this project");
      const parsed = parseGitHubRepositoryUrl(args.repositoryUrl);
      return fetchData(parsed.owner, parsed.name, args.limit ?? 30);
    },
  });
  makeTool("github.repository.read", "Read metadata for a repository registered to this project", (owner, repo) => input.client.repository(owner, repo));
  makeTool("github.issues.list", "List issues for a repository registered to this project", (owner, repo, limit) => input.client.issues(owner, repo, limit));
  makeTool("github.pull_requests.list", "List pull requests for a repository registered to this project", (owner, repo, limit) => input.client.pullRequests(owner, repo, limit));
}