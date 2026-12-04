import assert from "node:assert/strict";
import { test } from "node:test";
import type { Project } from "../src/domain/types.js";
import type { CreateProjectInput, ProjectRepository } from "../src/registry/project-repository.js";
import { ProjectService } from "../src/registry/project-service.js";

class MemoryProjectRepository implements ProjectRepository {
  readonly projects: Project[] = [];
  async create(input: CreateProjectInput): Promise<Project> {
    const now = new Date().toISOString();
    const project: Project = {
      id: `project-${this.projects.length + 1}`,
      name: input.name,
      description: input.description ?? "",
      status: input.status ?? "discovery",
      repositoryUrls: input.repositoryUrls ?? [],
      createdAt: now,
      updatedAt: now,
    };
    this.projects.push(project);
    return project;
  }
  async getById(organizationId: string, projectId: string): Promise<Project | null> {
    return this.projects.find((p) => p.id === projectId && organizationId === "org-1") ?? null;
  }
  async list(organizationId: string): Promise<Project[]> {
    return organizationId === "org-1" ? [...this.projects] : [];
  }
}

test("registers projects and normalizes duplicate repository URLs", async () => {
  const service = new ProjectService(new MemoryProjectRepository());
  const project = await service.register({
    organizationId: "org-1",
    name: "  VELNOR  ",
    repositoryUrls: ["https://github.com/vectolith/velnor", "https://github.com/vectolith/velnor"],
  });
  assert.equal(project.name, "VELNOR");
  assert.deepEqual(project.repositoryUrls, ["https://github.com/vectolith/velnor"]);
});

test("rejects non-GitHub and non-HTTPS repository URLs", async () => {
  const service = new ProjectService(new MemoryProjectRepository());
  await assert.rejects(
    service.register({ organizationId: "org-1", name: "Invalid", repositoryUrls: ["http://example.com/repo"] }),
    /https:\/\/github.com/,
  );
});

test("rejects blank project names", async () => {
  const service = new ProjectService(new MemoryProjectRepository());
  await assert.rejects(service.register({ organizationId: "org-1", name: "   " }), /Project name is required/);
});
