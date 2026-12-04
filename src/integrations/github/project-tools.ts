import type { ProjectService } from "../../registry/project-service.js";
import type { ToolRegistry } from "../../execution/tool-registry.js";
import { GitHubClient, parseGitHubRepositoryUrl } from "./client.js";

interface RepositoryInput { repositoryUrl: string; limit?: number; }
function validateRepositoryInput(value: unknown): value is RepositoryInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return typeof item.repositoryUrl === "string" && (item.limit === undefined || (typeof item.limit === "number" && Number.isInteger(item.limit) && item.limit >= 1 && item.limit <= 100));
}

export function registerGitHubReadTools(input: { registry: ToolRegistry; projects: ProjectService; client: GitHubClient }): void {
  const add = (name: string, description: string, fetchData: (owner: string, repo: string, limit: number) => Promise<unknown>) => input.registry.register({
    name, description, capability: "github:read", risk: "low", requiresApproval: false, timeoutMilliseconds: 20_000, maxOutputBytes: 128_000, validateInput: validateRepositoryInput,
    execute: async (args: RepositoryInput, signal, context) => {
      if (signal.aborted) throw signal.reason;
      const project = await input.projects.get(context.organizationId, context.projectId);
      if (!project || !project.repositoryUrls.includes(args.repositoryUrl)) throw new Error("Repository is not registered to this project");
      const parsed = parseGitHubRepositoryUrl(args.repositoryUrl);
      return fetchData(parsed.owner, parsed.name, args.limit ?? 30);
    },
  });
  add("github.repository.read", "Read metadata for a repository registered to this project", (owner, repo) => input.client.repository(owner, repo));
  add("github.issues.list", "List issues for a repository registered to this project", (owner, repo, limit) => input.client.issues(owner, repo, limit));
  add("github.pull_requests.list", "List pull requests for a repository registered to this project", (owner, repo, limit) => input.client.pullRequests(owner, repo, limit));
}