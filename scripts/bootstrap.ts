import { createDatabaseFromEnvironment } from "../src/db/client.js";
import { PostgresOrganizationRepository } from "../src/registry/organization-repository.js";

const name = process.env.ORGANIZATION_NAME?.trim();
if (!name) throw new Error("ORGANIZATION_NAME is required");
const pool = createDatabaseFromEnvironment();
try {
  const organization = await new PostgresOrganizationRepository(pool).create(name);
  process.stdout.write("Organization created. Set COMPANY_ORGANIZATION_ID=" + organization.id + "\n");
} finally {
  await pool.end();
}