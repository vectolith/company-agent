export interface Organization {
  id: string;
  name: string;
  createdAt: string;
}

export interface OrganizationRepository {
  create(name: string): Promise<Organization>;
  getById(id: string): Promise<Organization | null>;
}

export class PostgresOrganizationRepository implements OrganizationRepository {
  constructor(private readonly pool: import("pg").Pool) {}

  async create(name: string): Promise<Organization> {
    const result = await this.pool.query<{ id: string; name: string; created_at: Date }>(
      "INSERT INTO organizations (name) VALUES ($1) RETURNING id, name, created_at",
      [name.trim()],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Organization insert returned no row");
    return { id: row.id, name: row.name, createdAt: row.created_at.toISOString() };
  }

  async getById(id: string): Promise<Organization | null> {
    const result = await this.pool.query<{ id: string; name: string; created_at: Date }>(
      "SELECT id, name, created_at FROM organizations WHERE id = $1",
      [id],
    );
    const row = result.rows[0];
    return row ? { id: row.id, name: row.name, createdAt: row.created_at.toISOString() } : null;
  }
}
