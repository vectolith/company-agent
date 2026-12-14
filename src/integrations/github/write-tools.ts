import type { ProjectService } from "../../registry/project-service.js";
import type { ToolRegistry } from "../../execution/tool-registry.js";
import { parseGitHubRepositoryUrl } from "./client.js";
import { GitHubWriteClient } from "./write-client.js";

interface PullRequestInput {
  repositoryUrl: string;
  base: string;
  branch: string;
  title: string;
  body: string;
  changes: Array<{ path: string; content: string; message?: string }>;
}

function safeRef(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && value.length <= 120 &&
    !value.startsWith("/") && !value.startsWith("-") && !value.includes("..") &&
    /^[A-Za-z0-9._/-]+$/.test(value);
}

function isSensitivePath(path: string): boolean {
  const parts = path.toLowerCase().split("/");
  const name = parts.at(-1) ?? "";
  return parts.some((part) => part === ".env" || part.startsWith(".env.") || part === ".ssh" || part === "secrets" || part === ".npmrc" || part === ".pypirc") ||
    /\.(pem|key|p12|pfx)$/.test(name) || name === "id_rsa" || name === "id_ed25519";
}

function validatePullRequestInput(value: unknown): value is PullRequestInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  if (typeof item.repositoryUrl !== "string" || !safeRef(item.base) || !safeRef(item.branch) ||
      typeof item.title !== "string" || !item.title.trim() || item.title.length > 256 ||
      typeof item.body !== "string" || item.body.length > 12_000 ||
      !Array.isArray(item.changes) || item.changes.length < 1 || item.changes.length > 5) return false;
  const paths = new Set<string>();
  let totalBytes = 0;
  for (const raw of item.changes) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false;
    const change = raw as Record<string, unknown>;
    if (typeof change.path !== "string" || !change.path || change.path.length > 240 ||
        change.path.startsWith("/") || change.path.includes("\\") ||
        change.path.split("/").some((part) => !part || part === "." || part === "..") || isSensitivePath(change.path) ||
        typeof change.content !== "string" || change.content.length > 100_000 ||
        (change.message !== undefined && (typeof change.message !== "string" || change.message.length > 200)) ||
        paths.has(change.path)) return false;
    paths.add(change.path);
    totalBytes += Buffer.byteLength(change.content, "utf8");
  }
  return totalBytes <= 250_000;
}

export function registerGitHubWriteTools(input: { registry: ToolRegistry; projects: ProjectService; client: GitHubWriteClient }): void {
  input.registry.register<PullRequestInput, { number: number; url: string; branch: string; base: string; filesChanged: number }>({
    name: "github.pull_request.create",
    description: "Create a new branch, commit up to five text files and open a pull request in a repository registered to this project",
    capability: "github:write",
    risk: "critical",
    requiresApproval: true,
    timeoutMilliseconds: 120_000,
    maxOutputBytes: 16_384,
    validateInput: validatePullRequestInput,
    execute: async (args, signal, context) => {
      if (signal.aborted) throw signal.reason;
      const project = await input.projects.get(context.organizationId, context.projectId);
      if (!project || !project.repositoryUrls.includes(args.repositoryUrl)) {
        throw new Error("Repository is not registered to this project");
      }
      if (!context.taskId || args.branch !== "agent/" + context.taskId) {
        throw new Error("Agent branches must be uniquely bound to the executing task ID");
      }
      const parsed = parseGitHubRepositoryUrl(args.repositoryUrl);
      return input.client.createPullRequest({
        owner: parsed.owner,
        repository: parsed.name,
        base: args.base,
        branch: args.branch,
        title: args.title,
        body: args.body,
        changes: args.changes,
        signal,
      });
    },
  });
}
