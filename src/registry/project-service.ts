import type { Project } from "../domain/types.js";
import type { CreateProjectInput, ProjectRepository } from "./project-repository.js";
import { validateCreateProject } from "./project-repository.js";

export class ProjectService {
  constructor(private readonly repository: ProjectRepository) {}

  async register(input: CreateProjectInput): Promise<Project> {
    validateCreateProject(input);
    return this.repository.create({
      ...input,
      name: input.name.trim(),
      repositoryUrls: [...new Set(input.repositoryUrls ?? [])],
    });
  }

  get(organizationId: string, projectId: string): Promise<Project | null> {
    if (!organizationId.trim() || !projectId.trim()) throw new Error("Organization and project IDs are required");
    return this.repository.getById(organizationId, projectId);
  }

  list(organizationId: string): Promise<Project[]> {
    if (!organizationId.trim()) throw new Error("organizationId is required");
    return this.repository.list(organizationId);
  }
}
