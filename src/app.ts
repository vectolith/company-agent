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
import { ToolRegistry } from "./execution/tool-registry.js";
import { AgentRuntime } from "./intelligence/agent-runtime.js";
import { GitHubClient } from "./integrations/github/client.js";
import { checkHealth, type HealthStatus } from "./health.js";
import { registerGitHubReadTools } from "./integrations/github/project-tools.js";
import { GitHubWriteClient } from "./integrations/github/write-client.js";
import { registerGitHubWriteTools } from "./integrations/github/write-tools.js";

export interface CompanyAgent {
  organizations: OrganizationService;
  projects: ProjectService;
  tasks: TaskService;
  workers: WorkerQueue;
  memory: MemoryService;
  context: ContextAssembler;
  approvals: ApprovalService;
  models: { local: OllamaProvider };
  tools: ToolRegistry;
  runtime: AgentRuntime;
  health(): Promise<HealthStatus>;
  close(): Promise<void>;
}

export function createCompanyAgent(pool: Pool): CompanyAgent {
  const memory = new MemoryService(new PostgresMemoryRepository(pool));
  const projects = new ProjectService(new PostgresProjectRepository(pool));
  const models = { local: new OllamaProvider({ baseUrl: process.env.OLLAMA_BASE_URL }) };
  const tools = new ToolRegistry();
  const githubToken = process.env.GITHUB_TOKEN;
  registerGitHubReadTools({ registry: tools, projects, client: new GitHubClient({ token: githubToken }) });
  if (githubToken) registerGitHubWriteTools({ registry: tools, projects, client: new GitHubWriteClient(githubToken) });
  const approvals = new ApprovalService(new PostgresApprovalRepository(pool));
  const context = new ContextAssembler(memory, projects);
  const runtime = new AgentRuntime(models.local, context, tools, approvals);
  return {
    organizations: new OrganizationService(new PostgresOrganizationRepository(pool)),
    projects,
    tasks: new TaskService(new PostgresTaskRepository(pool)),
    workers: new PostgresWorkerQueue(pool),
    memory,
    context,
    approvals,
    models,
    tools,
    runtime,
    health: () => checkHealth(pool),
    close: () => pool.end(),
  };
}

export function createCompanyAgentFromEnvironment(): CompanyAgent {
  return createCompanyAgent(createDatabaseFromEnvironment());
}
