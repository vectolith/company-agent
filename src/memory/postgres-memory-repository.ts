import type { Pool } from "pg";
import type { CreateMemoryInput, MemoryRecord, MemoryRepository } from "./memory-repository.js";

interface MemoryRow {
  id: string;
  organization_id: string;
  project_id: string | null;
  record_type: MemoryRecord["recordType"];
  content: string;
  source_ref: string | null;
  confidence: string | number | null;
  verified_at: Date | null;
  created_at: Date;
}

function mapMemory(row: MemoryRow): MemoryRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    projectId: row.project_id,
    recordType: row.record_type,
    content: row.content,
    ...(row.source_ref ? { sourceRef: row.source_ref } : {}),
    ...(row.confidence !== null ? { confidence: Number(row.confidence) } : {}),
    ...(row.verified_at ? { verifiedAt: row.verified_at.toISOString() } : {}),
    createdAt: row.created_at.toISOString(),
  };
}

export class PostgresMemoryRepository implements MemoryRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: CreateMemoryInput): Promise<MemoryRecord> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      if (input.projectId) {
        const project = await client.query(
          "SELECT 1 FROM projects WHERE id = $1 AND organization_id = $2",
          [input.projectId, input.organizationId],
        );
        if (!project.rowCount) throw new Error("Project does not belong to the requested organization");
      }
      const result = await client.query<MemoryRow>(
        "INSERT INTO memory_records (organization_id, project_id, record_type, content, source_ref, confidence, verified_at) VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $7 THEN now() ELSE NULL END) RETURNING id, organization_id, project_id, record_type, content, source_ref, confidence, verified_at, created_at",
        [input.organizationId, input.projectId ?? null, input.recordType, input.content.trim(), input.sourceRef ?? null, input.confidence ?? null, input.verified ?? false],
      );
      const row = result.rows[0];
      if (!row) throw new Error("Memory insert returned no row");
      await client.query(
        "INSERT INTO audit_events (organization_id, project_id, actor_id, event_type, outcome, details) VALUES ($1, $2, $3, 'memory.created', 'success', $4::jsonb)",
        [input.organizationId, input.projectId ?? null, input.actorId ?? "system", JSON.stringify({ memoryId: row.id, recordType: input.recordType, sourceRef: input.sourceRef ?? null })],
      );
      await client.query("COMMIT");
      return mapMemory(row);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async retrieve(input: { organizationId: string; projectId?: string | null; limit?: number }): Promise<MemoryRecord[]> {
    const result = await this.pool.query<MemoryRow>(
      `SELECT id, organization_id, project_id, record_type, content, source_ref, confidence, verified_at, created_at
       FROM memory_records
       WHERE organization_id = $1 AND (project_id IS NULL OR project_id = $2)
       ORDER BY (project_id IS NOT NULL) DESC, verified_at DESC NULLS LAST, created_at DESC
       LIMIT $3`,
      [input.organizationId, input.projectId ?? null, Math.max(1, Math.min(200, Math.floor(input.limit ?? 50)))],
    );
    return result.rows.map(mapMemory);
  }
}
