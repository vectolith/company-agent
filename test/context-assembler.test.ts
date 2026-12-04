import assert from "node:assert/strict";
import { test } from "node:test";
import type { CreateMemoryInput, MemoryRecord, MemoryRepository } from "../src/memory/memory-repository.js";
import { MemoryService } from "../src/memory/memory-service.js";
import { ContextAssembler } from "../src/intelligence/context-assembler.js";

class Store implements MemoryRepository {
  async create(_input: CreateMemoryInput): Promise<MemoryRecord> { throw new Error("not used"); }
  async retrieve(input: { organizationId: string; projectId?: string | null }): Promise<MemoryRecord[]> {
    return [{
      id: "m1", organizationId: input.organizationId, projectId: input.projectId ?? null,
      recordType: "decision", content: "Use PostgreSQL", createdAt: new Date().toISOString(),
    }];
  }
}

test("assembles context only for an authorized project", async () => {
  const assembler = new ContextAssembler(new MemoryService(new Store()));
  const result = await assembler.assemble({
    organizationId: "org-1",
    projectId: "project-1",
    principal: { subjectId: "agent", projectIds: new Set(["project-1"]), capabilities: new Set(["memory:read"]) },
  });
  assert.match(result.text, /Use PostgreSQL/);
});

test("denies context retrieval without project permission", async () => {
  const assembler = new ContextAssembler(new MemoryService(new Store()));
  await assert.rejects(
    assembler.assemble({
      organizationId: "org-1",
      projectId: "project-2",
      principal: { subjectId: "agent", projectIds: new Set(["project-1"]), capabilities: new Set(["memory:read"]) },
    }),
    /Context access denied/,
  );
});
