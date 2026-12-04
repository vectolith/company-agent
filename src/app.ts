import type { Pool } from "pg";
import { createDatabaseFromEnvironment } from "./db/client.js";
import { PostgresTaskRepository } from "./execution/postgres-task-repository.js";
import { TaskService } from "./execution/task-service.js";
import { PostgresWorkerQueue } from "./execution/postgres-worker-queue.js";
import type { WorkerQueue } from "./execution/worker-queue.js";
import { PostgresMemoryRepository } from "./memory/postgres-memory-repository.js";
import { MemoryService } from "./memory/memory-service.js";
import { ContextAssembler } from "./intelligence/context-assembler.js";
import { PostgresOrganizationRepository } from "./registry/organization-repository.js";
import { OrganizationService } from "./registry/organization-service.js";
import { PostgresProjectRepository } from "./registry/postgres-project-repository.js";
import { ProjectService } from "./registry/project-service.js";
import { PostgresApprovalRepository } from "./policy/postgres-approval-repository.js";
import { ApprovalService } from "./policy/approval-service.js";
import { OllamaProvider } from "./models/ollama-provider.js";

export interface CompanyAgent {
  organizations: OrganizationService;
  projects: ProjectService;
  tasks: TaskService;
  workers: WorkerQueue;
  memory: MemoryService;
  context: ContextAssembler;
  approvals: ApprovalService;
  models: { local: OllamaProvider };
  close(): Promise<void>;
}

export function createCompanyAgent(pool: Pool): CompanyAgent {
  const memory = new MemoryService(new PostgresMemoryRepository(pool));
  const projects = new ProjectService(new PostgresProjectRepository(pool));
  return {
    organizations: new OrganizationService(new PostgresOrganizationRepository(pool)),
    projects,
    tasks: new TaskService(new PostgresTaskRepository(pool)),
    workers: new PostgresWorkerQueue(pool),
    memory,
    context: new ContextAssembler(memory, projects),
    approvals: new ApprovalService(new PostgresApprovalRepository(pool)),
    models: { local: new OllamaProvider({ baseUrl: process.env.OLLAMA_BASE_URL }) },
    close: () => pool.end(),
  };
}

export function createCompanyAgentFromEnvironment(): CompanyAgent {
  return createCompanyAgent(createDatabaseFromEnvironment());
}
