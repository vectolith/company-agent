import type { Project, ProjectStatus } from "../domain/types.js";

export interface CreateProjectInput {
  organizationId: string;
  actorId?: string;
  name: string;
  description?: string;
  status?: ProjectStatus;
  repositoryUrls?: string[];
}

export interface ProjectRepository {
  create(input: CreateProjectInput): Promise<Project>;
  getById(organizationId: string, projectId: string): Promise<Project | null>;
  list(organizationId: string): Promise<Project[]>;
}

export function validateCreateProject(input: CreateProjectInput): void {
  if (!input.organizationId.trim()) throw new Error("organizationId is required");
  if (!input.name.trim()) throw new Error("Project name is required");
  if (input.name.length > 120) throw new Error("Project name must be 120 characters or fewer");
  if ((input.description ?? "").length > 4_000) throw new Error("Description must be 4,000 characters or fewer");
  for (const url of input.repositoryUrls ?? []) {
    let parsed: URL;
    try { parsed = new URL(url); } catch { throw new Error(`Invalid repository URL: ${url}`); }
    if (parsed.protocol !== "https:" || parsed.hostname !== "github.com") {
      throw new Error("Repository URLs must use https://github.com");
    }
  }
}
