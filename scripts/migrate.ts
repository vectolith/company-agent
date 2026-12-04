import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDatabaseFromEnvironment } from "../src/db/client.js";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const migrationDirectory = join(root, "db", "migrations");
const pool = createDatabaseFromEnvironment();

try {
  await pool.query(\`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )\`);
  const files = (await readdir(migrationDirectory))
    .filter((name) => /^\\d+_[a-z0-9_-]+\\.sql$/.test(name))
    .sort();

  for (const filename of files) {
    const alreadyApplied = await pool.query(
      "SELECT 1 FROM schema_migrations WHERE filename = $1",
      [filename],
    );
    if (alreadyApplied.rowCount) continue;

    const sql = await readFile(join(migrationDirectory, filename), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [filename]);
      await client.query("COMMIT");
      process.stdout.write(\`Applied \${filename}\n\`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
} finally {
  await pool.end();
}
