import type { ExecutionPrincipal } from "../policy/authorization.js";
import type { WorkerQueue } from "./worker-queue.js";
import type { TaskService } from "./task-service.js";
import type { AgentRuntime } from "../intelligence/agent-runtime.js";
import type { ToolRegistry } from "./tool-registry.js";

export interface AgentTaskWorkerOptions {
  workerId: string;
  modelName: string;
}

/** Processes one durable task. Elevated-risk tools are rejected by the runtime unless a separate approval workflow handles them. */
export class AgentTaskWorker {
  constructor(
    private readonly queue: WorkerQueue,
    private readonly tasks: TaskService,
    private readonly runtime: AgentRuntime,
    private readonly tools: ToolRegistry,
    private readonly options: AgentTaskWorkerOptions,
  ) {
    if (!options.workerId.trim() || !options.modelName.trim()) throw new Error("Worker ID and model name are required");
  }

  async processOne(): Promise<boolean> {
    const task = await this.queue.claimNext(this.options.workerId, 180_000);
    if (!task) return false;
    try {
      const work = await this.tasks.getExecutionInput(task.projectId, task.id);
      if (!work) throw new Error("Claimed task execution input was not found");
      const objective = typeof work.input.objective === "string" ? work.input.objective : task.title;
      const capabilities = new Set(this.tools.describe().map((tool) => tool.capability));
      capabilities.add("memory:read");
      const principal: ExecutionPrincipal = {
        subjectId: "company-agent-worker:" + this.options.workerId,
        projectIds: new Set([task.projectId]),
        capabilities,
      };
      const proposal = await this.runtime.propose({
        organizationId: work.organizationId,
        projectId: task.projectId,
        principal,
        modelName: this.options.modelName,
        objective,
      });
      if (proposal.proposal.tool === "no_action") {
        await this.queue.complete(task.id, this.options.workerId, { status: "no_action", reason: proposal.proposal.reason, model: proposal.model });
        return true;
      }
      const result = await this.runtime.executeProposed({ proposal, principal });
      await this.queue.complete(task.id, this.options.workerId, {
        status: "executed",
        proposal: proposal.proposal,
        result: { tool: result.tool, output: result.output, durationMilliseconds: result.durationMilliseconds },
        model: proposal.model,
      });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown worker error";
      await this.queue.fail(task.id, this.options.workerId, message);
      return true;
    }
  }
}
