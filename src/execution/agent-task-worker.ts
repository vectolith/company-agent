import type { ExecutionPrincipal } from "../policy/authorization.js";
import type { WorkerQueue } from "./worker-queue.js";
import type { TaskService } from "./task-service.js";
import type { AgentObservation, AgentProposal, AgentRuntime } from "../intelligence/agent-runtime.js";
import type { ToolRegistry } from "./tool-registry.js";
import type { ApprovalService } from "../policy/approval-service.js";

export interface AgentTaskWorkerOptions {
  workerId: string;
  modelName: string;
  logger?: (entry: Record<string, unknown>) => void;
}

function isAgentProposal(value: unknown): value is AgentProposal {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proposal = value as Record<string, unknown>;
  if (typeof proposal.organizationId !== "string" || typeof proposal.projectId !== "string" ||
      typeof proposal.taskId !== "string" || typeof proposal.model !== "string" ||
      typeof proposal.proposal !== "object" || proposal.proposal === null) return false;
  const action = proposal.proposal as Record<string, unknown>;
  return typeof action.tool === "string" && typeof action.reason === "string" &&
    Object.hasOwn(action, "arguments") && (proposal.observations === undefined || Array.isArray(proposal.observations));
}

function redactSensitiveValue(value: unknown): unknown {
  if (typeof value === "string") return value
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED PRIVATE KEY]")
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, "[REDACTED GITHUB TOKEN]")
    .replace(/\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g, "[REDACTED GITHUB TOKEN]")
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED AWS KEY]")
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g, "[REDACTED SLACK TOKEN]");
  if (Array.isArray(value)) return value.map(redactSensitiveValue);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, redactSensitiveValue(item)]));
  return value;
}

function boundObservation(output: unknown): unknown {
  const redacted = redactSensitiveValue(output);
  let serialized: string;
  try { serialized = JSON.stringify(redacted) ?? "null"; }
  catch { return { error: "Tool output was not JSON serializable" }; }
  if (Buffer.byteLength(serialized, "utf8") <= 16_000) return redacted;
  return { truncated: true, preview: serialized.slice(0, 16_000) };
}

/** Executes bounded multi-step tasks; consequential actions pause for exact, persisted operator approval. */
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

  private assertActive(signal: AbortSignal): void {
    if (signal.aborted) throw signal.reason ?? new Error("Task cancelled or worker lease lost");
  }

  private log(event: string, fields: Record<string, unknown> = {}): void {
    this.options.logger?.({ timestamp: new Date().toISOString(), event, workerId: this.options.workerId, ...fields });
  }

  async processOne(): Promise<boolean> {
    const task = await this.queue.claimNext(this.options.workerId, 180_000);
    if (!task) return false;
    this.log("task.claimed", { taskId: task.id, projectId: task.projectId });
    let leaseLost = false;
    const cancellation = new AbortController();
    const heartbeat = setInterval(() => {
      void this.queue.heartbeat(task.id, this.options.workerId, 180_000)
         .then((renewed) => { if (!renewed) { leaseLost = true; cancellation.abort(new Error("Task cancelled or worker lease lost")); } })
        .catch(() => { leaseLost = true; cancellation.abort(new Error("Worker lease heartbeat failed")); });
    }, 2_000);
    heartbeat.unref();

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
      const objective = typeof work.input.objective === "string" ? work.input.objective : task.title;
      const observations: AgentObservation[] = [];

      if (work.pendingProposal !== undefined || work.pendingApprovalId !== undefined) {
        if (!isAgentProposal(work.pendingProposal) || !work.pendingApprovalId ||
            work.pendingProposal.taskId !== task.id || work.pendingProposal.projectId !== task.projectId ||
            work.pendingProposal.organizationId !== work.organizationId) {
          throw new Error("Persisted approval proposal is incomplete or outside the claimed task scope");
        }
        const savedProposal = work.pendingProposal;
        observations.push(...(savedProposal.observations ?? []).slice(-5));
        this.assertActive(cancellation.signal);
        const result = await this.runtime.executeApproved({
          proposal: savedProposal,
          principal,
          approvalId: work.pendingApprovalId,
          signal: cancellation.signal,
        });
        observations.push({ tool: result.tool, output: boundObservation(result.output) });
        this.log("task.approval_resumed", { taskId: task.id, projectId: task.projectId, tool: result.tool });
        this.log("task.tool_completed", { taskId: task.id, projectId: task.projectId, tool: result.tool, step: observations.length });
        this.assertActive(cancellation.signal);
        if (observations.length >= 5) {
          await this.queue.complete(task.id, this.options.workerId, { status: "step_limit_reached", observations, stepsCompleted: observations.length });
          this.log("task.completed", { taskId: task.id, projectId: task.projectId, status: "step_limit_reached", stepsCompleted: observations.length });
          return true;
        }
      }

      for (let step = observations.length; step < 5; step += 1) {
        this.assertActive(cancellation.signal);
        const proposal = await this.runtime.propose({
          organizationId: work.organizationId,
          projectId: task.projectId,
          taskId: task.id,
          principal,
          modelName: this.options.modelName,
          objective,
          observations,
          signal: cancellation.signal,
        });
        this.assertActive(cancellation.signal);
        if (proposal.proposal.tool === "no_action") {
          this.assertActive(cancellation.signal);
          await this.queue.complete(task.id, this.options.workerId, {
            status: observations.length > 0 ? "completed" : "no_action",
            reason: proposal.proposal.reason,
            model: proposal.model,
            observations,
            stepsCompleted: observations.length,
          });
          this.log("task.completed", { taskId: task.id, projectId: task.projectId, status: observations.length > 0 ? "completed" : "no_action", stepsCompleted: observations.length });
          return true;
        }
        const descriptor = this.tools.describe().find((tool) => tool.name === proposal.proposal.tool);
        if (!descriptor) throw new Error("Model proposed a tool that is not registered");
        if (descriptor.requiresApproval || descriptor.risk === "high" || descriptor.risk === "critical") {
          this.assertActive(cancellation.signal);
          await this.approvals.request({
            projectId: task.projectId,
            taskId: task.id,
            action: this.runtime.approvalAction(proposal),
            reason: proposal.proposal.reason,
            requestedBy: principal.subjectId,
            proposal: { ...proposal, observations: observations.slice(-5) },
          });
          this.assertActive(cancellation.signal);
          this.log("task.awaiting_approval", { taskId: task.id, projectId: task.projectId, tool: proposal.proposal.tool });
          return true;
        }
        const result = await this.runtime.executeProposed({ proposal, principal, signal: cancellation.signal });
        this.assertActive(cancellation.signal);
        observations.push({ tool: result.tool, output: boundObservation(result.output) });
        this.assertActive(cancellation.signal);
        if (step === 4) {
          await this.queue.complete(task.id, this.options.workerId, {
            status: "step_limit_reached",
            observations,
            stepsCompleted: observations.length,
            reason: "The bounded five-step execution budget was exhausted",
          });
          this.log("task.completed", { taskId: task.id, projectId: task.projectId, status: "step_limit_reached", stepsCompleted: observations.length });
          return true;
        }
      }
      return true;
    } catch (error) {
      if (!leaseLost && !cancellation.signal.aborted) {
        const message = error instanceof Error ? error.message : "Unknown worker error";
        this.log("task.failed_or_retrying", { taskId: task.id, projectId: task.projectId, error: String(redactSensitiveValue(message)).slice(0, 240) });
        await this.queue.fail(task.id, this.options.workerId, message);
      } else {
        this.log("task.lease_lost", { taskId: task.id, projectId: task.projectId });
      }
      return true;
    } finally {
      clearInterval(heartbeat);
    }
  }
}
