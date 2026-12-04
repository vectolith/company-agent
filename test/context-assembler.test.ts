import assert from "node:assert/strict";
import { test } from "node:test";
import type { CreateMemoryInput, MemoryRecord, MemoryRepository } from "../src/memory/memory-repository.js";
import { MemoryService } from "../src/memory/memory-service.js";
import { ContextAssembler } from "../src/intelligence/context-assembler.js";
import type { ProjectService } from "../src/registry/project-service.js";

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
  const assembler = new ContextAssembler(new MemoryService(new Store()), { get: async () => ({ id: "project-1" }) } as unknown as ProjectService);
  const result = await assembler.assemble({
    organizationId: "org-1",
    projectId: "project-1",
    principal: { subjectId: "agent", projectIds: new Set(["project-1"]), capabilities: new Set(["memory:read"]) },
  });
  assert.match(result.text, /Use PostgreSQL/);
});

test("denies context retrieval without project permission", async () => {
  const assembler = new ContextAssembler(new MemoryService(new Store()), { get: async () => ({ id: "project-2" }) } as unknown as ProjectService);
  await assert.rejects(
    assembler.assemble({
      organizationId: "org-1",
      projectId: "project-2",
      principal: { subjectId: "agent", projectIds: new Set(["project-1"]), capabilities: new Set(["memory:read"]) },
    }),
    /Context access denied/,
  );
});

test("rejects a project identifier belonging to another organization before reading memory", async () => {
  let recalled = false;
  const memory = new MemoryService({
    create: async () => { throw new Error("not used"); },
    retrieve: async () => { recalled = true; return []; },
  });
  const projects = { get: async () => null } as unknown as ProjectService;
  const assembler = new ContextAssembler(memory, projects);
  await assert.rejects(assembler.assemble({
    organizationId: "org-attacker", projectId: "project-victim",
    principal: { subjectId: "agent", projectIds: new Set(["project-victim"]), capabilities: new Set(["memory:read"]) },
  }), /does not belong to organization/);
  assert.equal(recalled, false);
});
