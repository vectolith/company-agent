import type { CreateMemoryInput, MemoryRecord, MemoryRepository } from "./memory-repository.js";

export class MemoryService {
  constructor(private readonly repository: MemoryRepository) {}

  async remember(input: CreateMemoryInput): Promise<MemoryRecord> {
    if (!input.organizationId.trim()) throw new Error("organizationId is required");
    if (!input.content.trim()) throw new Error("Memory content is required");
    if (input.content.length > 30_000) throw new Error("Memory content is too long");
    if (input.confidence !== undefined && (input.confidence < 0 || input.confidence > 1)) {
      throw new Error("Memory confidence must be between 0 and 1");
    }
    return this.repository.create(input);
  }

  recall(input: { organizationId: string; projectId?: string | null; limit?: number }): Promise<MemoryRecord[]> {
    if (!input.organizationId.trim()) throw new Error("organizationId is required");
    if (input.limit !== undefined && (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 200)) throw new Error("Memory limit must be an integer from 1 to 200");
    return this.repository.retrieve(input);
  }
}
