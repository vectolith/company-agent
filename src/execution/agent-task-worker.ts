import type { ExecutionPrincipal } from "../policy/authorization.js";
import type { WorkerQueue } from "./worker-queue.js";
import type { TaskService } from "./task-service.js";
import type { AgentProposal, AgentRuntime } from "../intelligence/agent-runtime.js";
import type { ToolRegistry } from "./tool-registry.js";
import type { ApprovalService } from "../policy/approval-service.js";

export interface AgentTaskWorkerOptions {
  workerId: string;
  modelName: string;
}

function isAgentProposal(value: unknown): value is AgentProposal {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proposal = value as Record<string, unknown>;
  if (typeof proposal.organizationId !== "string" || typeof proposal.projectId !== "string" || typeof proposal.taskId !== "string" ||
      typeof proposal.model !== "string" || typeof proposal.proposal !== "object" || proposal.proposal === null) return false;
  const action = proposal.proposal as Record<string, unknown>;
  return typeof action.tool === "string" && typeof action.reason === "string" && Object.hasOwn(action, "arguments");
}

/** Processes durable tasks; elevated-risk actions pause for an exact, persisted operator approval. */
export class AgentTaskWorker {
  constructor(
    private readonly queue: WorkerQueue,
    private readonly tasks: TaskService,
    private readonly runtime: AgentRuntime,
    private readonly tools: ToolRegistry,
    private readonly approvals: ApprovalService,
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
      const capabilities = new Set(this.tools.describe().map((tool) => tool.capability));
      capabilities.add("memory:read");
      const principal: ExecutionPrincipal = {
        subjectId: "company-agent-worker:" + this.options.workerId,
        projectIds: new Set([task.projectId]),
        capabilities,
      };

      if (work.pendingProposal !== undefined || work.pendingApprovalId !== undefined) {
        if (!isAgentProposal(work.pendingProposal) || !work.pendingApprovalId || work.pendingProposal.taskId !== task.id || work.pendingProposal.projectId !== task.projectId || work.pendingProposal.organizationId !== work.organizationId) {
          throw new Error("Persisted approval proposal is incomplete or invalid");
        }
        const result = await this.runtime.executeApproved({
          proposal: work.pendingProposal,
          principal,
          approvalId: work.pendingApprovalId,
        });
        await this.queue.complete(task.id, this.options.workerId, {
          status: "executed_after_approval",
          proposal: work.pendingProposal.proposal,
          result: { tool: result.tool, output: result.output, durationMilliseconds: result.durationMilliseconds },
          model: work.pendingProposal.model,
        });
        return true;
      }

      const objective = typeof work.input.objective === "string" ? work.input.objective : task.title;
      const proposal = await this.runtime.propose({
        organizationId: work.organizationId,
        projectId: task.projectId,
        taskId: task.id,
        principal,
        modelName: this.options.modelName,
        objective,
      });
      if (proposal.proposal.tool === "no_action") {
        await this.queue.complete(task.id, this.options.workerId, { status: "no_action", reason: proposal.proposal.reason, model: proposal.model });
        return true;
      }
      const descriptor = this.tools.describe().find((tool) => tool.name === proposal.proposal.tool);
      if (!descriptor) throw new Error("Model proposed a tool that is not registered");
      if (descriptor.requiresApproval || descriptor.risk === "high" || descriptor.risk === "critical") {
        await this.approvals.request({
          projectId: task.projectId,
          taskId: task.id,
          action: this.runtime.approvalAction(proposal),
          reason: proposal.proposal.reason,
          requestedBy: principal.subjectId,
          proposal,
        });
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
