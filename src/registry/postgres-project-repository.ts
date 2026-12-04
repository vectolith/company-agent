import type { Pool } from "pg";
import type { Project, ProjectStatus } from "../domain/types.js";
import type { CreateProjectInput, ProjectRepository } from "./project-repository.js";

interface ProjectRow {
  id: string;
  name: string;
  description: string;
  status: ProjectStatus;
  created_at: Date;
  updated_at: Date;
}

function mapProject(row: ProjectRow, repositoryUrls: string[] = []): Project {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    repositoryUrls,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export class PostgresProjectRepository implements ProjectRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: CreateProjectInput): Promise<Project> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const inserted = await client.query<ProjectRow>(
        `INSERT INTO projects (organization_id, name, description, status)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, description, status, created_at, updated_at`,
        [input.organizationId, input.name.trim(), input.description ?? "", input.status ?? "discovery"],
      );
      const row = inserted.rows[0];
      if (!row) throw new Error("Project insert returned no row");
      const urls = [...new Set(input.repositoryUrls ?? [])];
      for (const url of urls) {
        await client.query(
          `INSERT INTO repositories (project_id, provider, repository_url)
           VALUES ($1, 'github', $2)`,
          [row.id, url],
        );
      }
      await client.query(
        "INSERT INTO audit_events (organization_id, project_id, actor_id, event_type, outcome, details) VALUES ($1, $2, $3, 'project.created', 'success', $4::jsonb)",
        [input.organizationId, row.id, input.actorId ?? "system", JSON.stringify({ projectName: input.name.trim(), repositoryCount: urls.length })],
      );
      await client.query("COMMIT");
      return mapProject(row, urls);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async getById(organizationId: string, projectId: string): Promise<Project | null> {
    const result = await this.pool.query<ProjectRow & { repository_urls: string[] }>(
      `SELECT p.id, p.name, p.description, p.status, p.created_at, p.updated_at,
              COALESCE(array_agg(r.repository_url) FILTER (WHERE r.repository_url IS NOT NULL), '{}') AS repository_urls
       FROM projects p LEFT JOIN repositories r ON r.project_id = p.id
       WHERE p.organization_id = $1 AND p.id = $2
       GROUP BY p.id`,
      [organizationId, projectId],
    );
    const row = result.rows[0];
    return row ? mapProject(row, row.repository_urls) : null;
  }

  async list(organizationId: string): Promise<Project[]> {
    const result = await this.pool.query<ProjectRow & { repository_urls: string[] }>(
      `SELECT p.id, p.name, p.description, p.status, p.created_at, p.updated_at,
              COALESCE(array_agg(r.repository_url) FILTER (WHERE r.repository_url IS NOT NULL), '{}') AS repository_urls
       FROM projects p LEFT JOIN repositories r ON r.project_id = p.id
       WHERE p.organization_id = $1
       GROUP BY p.id ORDER BY p.created_at ASC`,
      [organizationId],
    );
    return result.rows.map((row) => mapProject(row, row.repository_urls));
  }
}
