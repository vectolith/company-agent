import type { Pool } from "pg";

export interface HealthStatus {
  status: "ok" | "degraded";
  database: "reachable" | "unreachable";
  checkedAt: string;
}

export async function checkHealth(pool: Pool): Promise<HealthStatus> {
  try {
    await pool.query("SELECT 1");
    return { status: "ok", database: "reachable", checkedAt: new Date().toISOString() };
  } catch {
    return { status: "degraded", database: "unreachable", checkedAt: new Date().toISOString() };
  }
}
