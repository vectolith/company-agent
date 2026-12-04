import assert from "node:assert/strict";
import { test } from "node:test";
import type { CreateMemoryInput, MemoryRecord, MemoryRepository } from "../src/memory/memory-repository.js";
import { MemoryService } from "../src/memory/memory-service.js";

class MemoryStore implements MemoryRepository {
  readonly records: MemoryRecord[] = [];
  async create(input: CreateMemoryInput): Promise<MemoryRecord> {
    const record: MemoryRecord = {
      id: String(this.records.length + 1),
      organizationId: input.organizationId,
      projectId: input.projectId ?? null,
      recordType: input.recordType,
      content: input.content,
      createdAt: new Date().toISOString(),
    };
    this.records.push(record);
    return record;
  }
  async retrieve(input: { organizationId: string; projectId?: string | null }): Promise<MemoryRecord[]> {
    return this.records.filter((record) => record.organizationId === input.organizationId &&
      (record.projectId === null || record.projectId === (input.projectId ?? null)));
  }
}

test("stores and recalls organization and project memory within scope", async () => {
  const store = new MemoryStore();
  const service = new MemoryService(store);
  await service.remember({ organizationId: "org-1", recordType: "decision", content: "Use TypeScript" });
  await service.remember({ organizationId: "org-1", projectId: "project-1", recordType: "fact", content: "Project fact" });
  await service.remember({ organizationId: "org-1", projectId: "project-2", recordType: "fact", content: "Other project" });
  const recalled = await service.recall({ organizationId: "org-1", projectId: "project-1" });
  assert.deepEqual(recalled.map((item) => item.content), ["Use TypeScript", "Project fact"]);
});

test("rejects invalid confidence", async () => {
  const service = new MemoryService(new MemoryStore());
  await assert.rejects(
    service.remember({ organizationId: "org-1", recordType: "fact", content: "x", confidence: 1.5 }),
    /between 0 and 1/,
  );
});
