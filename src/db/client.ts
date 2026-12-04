import { Pool, type PoolConfig } from "pg";

export interface DatabaseConfig {
  connectionString: string;
  maxConnections?: number;
  connectionTimeoutMillis?: number;
  idleTimeoutMillis?: number;
  ssl?: PoolConfig["ssl"];
}

/** Creates a bounded PostgreSQL pool. It does not connect until queried. */
export function createDatabase(config: DatabaseConfig): Pool {
  if (!config.connectionString.trim()) {
    throw new Error("DATABASE_URL must be a non-empty connection string");
  }

  return new Pool({
    connectionString: config.connectionString,
    max: config.maxConnections ?? 5,
    connectionTimeoutMillis: config.connectionTimeoutMillis ?? 5_000,
    idleTimeoutMillis: config.idleTimeoutMillis ?? 30_000,
    ...(config.ssl ? { ssl: config.ssl } : {}),
  });
}

export function createDatabaseFromEnvironment(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured. Copy .env.example for local setup.");
  }
  const ssl = process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined;
  return createDatabase({ connectionString, ...(ssl ? { ssl } : {}) });
}
