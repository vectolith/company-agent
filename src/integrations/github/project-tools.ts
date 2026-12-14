import type { ProjectService } from "../../registry/project-service.js";
import type { ToolRegistry } from "../../execution/tool-registry.js";
import { GitHubClient, parseGitHubRepositoryUrl } from "./client.js";

interface RepositoryInput { repositoryUrl: string; limit?: number; }
function validateRepositoryInput(value: unknown): value is RepositoryInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return typeof item.repositoryUrl === "string" && (item.limit === undefined || (typeof item.limit === "number" && Number.isInteger(item.limit) && item.limit >= 1 && item.limit <= 100));
}

interface FileInput { repositoryUrl: string; path: string; ref?: string; }
interface RefInput { repositoryUrl: string; ref: string; }
function isSensitiveReadPath(path: string): boolean {
  const parts = path.toLowerCase().split("/");
  const name = parts.at(-1) ?? "";
  return parts.some((part) => part === ".env" || part.startsWith(".env.") || part === ".ssh" || part === "secrets" || part === ".npmrc" || part === ".pypirc") ||
    /\.(pem|key|p12|pfx)$/.test(name) || name === "id_rsa" || name === "id_ed25519";
}

function validateFileInput(value: unknown): value is FileInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  if (typeof item.repositoryUrl !== "string" || typeof item.path !== "string" ||
      !item.path || item.path.length > 240 || item.path.startsWith("/") || item.path.includes("\\") ||
      item.path.split("/").some((part) => !part || part === "." || part === "..") || isSensitiveReadPath(item.path)) return false;
  return item.ref === undefined || (typeof item.ref === "string" && item.ref.length > 0 && item.ref.length <= 120 && !item.ref.includes(".."));
}

function validateRefInput(value: unknown): value is RefInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return typeof item.repositoryUrl === "string" && typeof item.ref === "string" && item.ref.length > 0 && item.ref.length <= 120 && !item.ref.includes("..");
}

export function registerGitHubReadTools(input: { registry: ToolRegistry; projects: ProjectService; client: GitHubClient }): void {
  const add = (name: string, description: string, fetchData: (owner: string, repo: string, limit: number, signal: AbortSignal) => Promise<unknown>) => input.registry.register({
    name, description, capability: "github:read", risk: "low", requiresApproval: false, timeoutMilliseconds: 20_000, maxOutputBytes: 128_000, validateInput: validateRepositoryInput,
    execute: async (args: RepositoryInput, signal, context) => {
      if (signal.aborted) throw signal.reason;
      const project = await input.projects.get(context.organizationId, context.projectId);
      if (!project || !project.repositoryUrls.includes(args.repositoryUrl)) throw new Error("Repository is not registered to this project");
      const parsed = parseGitHubRepositoryUrl(args.repositoryUrl);
      return fetchData(parsed.owner, parsed.name, args.limit ?? 30, signal);
    },
  });
  add("github.repository.read", "Read metadata for a repository registered to this project", (owner, repo, _limit, signal) => input.client.repository(owner, repo, signal));
  add("github.issues.list", "List issues for a repository registered to this project", (owner, repo, limit, signal) => input.client.issues(owner, repo, limit, signal));
  add("github.pull_requests.list", "List pull requests for a repository registered to this project", (owner, repo, limit, signal) => input.client.pullRequests(owner, repo, limit, signal));
  add("github.workflow_runs.list", "List recent workflow runs for a repository registered to this project", (owner, repo, limit, signal) => input.client.workflowRuns(owner, repo, limit, signal));
  input.registry.register<RefInput, Awaited<ReturnType<GitHubClient["checkRuns"]>>>({
    name: "github.check_runs.list", description: "Read check-run status for a commit or pull request head in a repository registered to this project", capability: "github:read", risk: "low", requiresApproval: false,
    timeoutMilliseconds: 20_000, maxOutputBytes: 128_000, validateInput: validateRefInput,
    execute: async (args, signal, context) => {
      if (signal.aborted) throw signal.reason;
      const project = await input.projects.get(context.organizationId, context.projectId);
      if (!project || !project.repositoryUrls.includes(args.repositoryUrl)) throw new Error("Repository is not registered to this project");
      const parsed = parseGitHubRepositoryUrl(args.repositoryUrl);
      return input.client.checkRuns(parsed.owner, parsed.name, args.ref, signal);
    },
  });
  input.registry.register<FileInput, Awaited<ReturnType<GitHubClient["file"]>>>({
    name: "github.file.read", description: "Read a bounded text file from a repository registered to this project", capability: "github:read", risk: "low", requiresApproval: false,
    timeoutMilliseconds: 20_000, maxOutputBytes: 128_000, validateInput: validateFileInput,
    execute: async (args, signal, context) => {
      if (signal.aborted) throw signal.reason;
      const project = await input.projects.get(context.organizationId, context.projectId);
      if (!project || !project.repositoryUrls.includes(args.repositoryUrl)) throw new Error("Repository is not registered to this project");
      const parsed = parseGitHubRepositoryUrl(args.repositoryUrl);
      return input.client.file(parsed.owner, parsed.name, args.path, args.ref ?? "HEAD", signal);
    },
  });
}