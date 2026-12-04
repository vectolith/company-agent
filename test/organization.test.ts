import assert from "node:assert/strict";
import { test } from "node:test";
import type { Organization, OrganizationRepository } from "../src/registry/organization-repository.js";
import { OrganizationService } from "../src/registry/organization-service.js";

class MemoryOrganizationRepository implements OrganizationRepository {
  private readonly values = new Map<string, Organization>();
  async create(name: string): Promise<Organization> {
    const value = { id: "org-1", name, createdAt: new Date().toISOString() };
    this.values.set(value.id, value);
    return value;
  }
  async getById(id: string): Promise<Organization | null> {
    return this.values.get(id) ?? null;
  }
}

test("creates an organization and retrieves it", async () => {
  const service = new OrganizationService(new MemoryOrganizationRepository());
  const created = await service.create(" Vectolith ");
  assert.equal(created.name, "Vectolith");
  assert.equal((await service.get(created.id))?.id, created.id);
});

test("rejects blank organization names", async () => {
  const service = new OrganizationService(new MemoryOrganizationRepository());
  await assert.rejects(service.create("  "), /Organization name is required/);
});
