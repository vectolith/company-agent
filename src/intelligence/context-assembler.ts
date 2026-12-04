import type { ExecutionPrincipal } from "../policy/authorization.js";
import { authorize } from "../policy/authorization.js";
import type { MemoryRecord } from "../memory/memory-repository.js";
import type { MemoryService } from "../memory/memory-service.js";
import type { ProjectService } from "../registry/project-service.js";

export interface AssembledContext {
  organizationId: string;
  projectId: string;
  records: MemoryRecord[];
  text: string;
  truncated: boolean;
}

export class ContextAssembler {
  constructor(private readonly memory: MemoryService, private readonly projects: ProjectService) {}

  async assemble(input: {
    organizationId: string;
    projectId: string;
    principal: ExecutionPrincipal;
    maxCharacters?: number;
    limit?: number;
  }): Promise<AssembledContext> {
    const decision = authorize(input.principal, {
      projectId: input.projectId,
      capability: "memory:read",
      risk: "low",
      requiresApproval: false,
    });
    if (!decision.allowed) throw new Error(`Context access denied: ${decision.reason}`);

    const project = await this.projects.get(input.organizationId, input.projectId);
    if (!project) throw new Error("Context access denied: project does not belong to organization");

    const records = await this.memory.recall({
      organizationId: input.organizationId,
      projectId: input.projectId,
      limit: input.limit ?? 100,
    });
    const maxCharacters = Math.max(1_000, Math.min(100_000, input.maxCharacters ?? 24_000));
    const sections: string[] = [];
    const included: MemoryRecord[] = [];
    let used = 0;
    let truncated = false;

    for (const record of records) {
      const section = `[${record.recordType}] ${record.content}`;
      const cost = section.length + 1;
      if (used + cost > maxCharacters) {
        truncated = true;
        continue;
      }
      sections.push(section);
      included.push(record);
      used += cost;
    }

    return {
      organizationId: input.organizationId,
      projectId: input.projectId,
      records: included,
      text: sections.join("\n"),
      truncated,
    };
  }
}
