import type { Organization, OrganizationRepository } from "./organization-repository.js";

export class OrganizationService {
  constructor(private readonly repository: OrganizationRepository) {}

  async create(name: string): Promise<Organization> {
    const normalized = name.trim();
    if (!normalized) throw new Error("Organization name is required");
    if (normalized.length > 160) throw new Error("Organization name must be 160 characters or fewer");
    return this.repository.create(normalized);
  }

  get(id: string): Promise<Organization | null> {
    if (!id.trim()) throw new Error("Organization ID is required");
    return this.repository.getById(id);
  }
}
