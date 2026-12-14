import { authorize, type ExecutionPrincipal, type RiskLevel } from "../policy/authorization.js";

export interface RegisteredTool<Input = unknown, Output = unknown> {
  name: string;
  description: string;
  capability: string;
  risk: RiskLevel;
  requiresApproval: boolean;
  timeoutMilliseconds: number;
  maxOutputBytes: number;
  validateInput(value: unknown): value is Input;
  execute(input: Input, signal: AbortSignal, context: { organizationId: string; projectId: string; taskId?: string; principal: ExecutionPrincipal }): Promise<Output>;
}

export interface ToolExecutionResult {
  tool: string;
  output: unknown;
  durationMilliseconds: number;
}

export class ToolRegistry {
  private readonly tools = new Map<string, RegisteredTool<any, any>>();

  register<Input, Output>(tool: RegisteredTool<Input, Output>): void {
    if (!/^[a-z][a-z0-9_.-]{1,79}$/.test(tool.name)) throw new Error("Invalid tool name");
    if (this.tools.has(tool.name)) throw new Error(`Tool already registered: ${tool.name}`);
    if (!tool.description.trim() || !tool.capability.trim()) throw new Error("Tool description and capability are required");
    if (!Number.isFinite(tool.timeoutMilliseconds) || tool.timeoutMilliseconds < 1 || tool.timeoutMilliseconds > 300_000) {
      throw new Error("Tool timeout must be between 1 and 300000 milliseconds");
    }
    if (!Number.isInteger(tool.maxOutputBytes) || tool.maxOutputBytes < 1 || tool.maxOutputBytes > 1_000_000) {
      throw new Error("Tool output limit must be between 1 and 1000000 bytes");
    }
    if (tool.risk === "critical" && !tool.requiresApproval) throw new Error("Critical tools must require approval");
    this.tools.set(tool.name, tool);
  }

  describe(): Array<Pick<RegisteredTool, "name" | "description" | "capability" | "risk" | "requiresApproval">> {
    return [...this.tools.values()].map(({ name, description, capability, risk, requiresApproval }) =>
      ({ name, description, capability, risk, requiresApproval }));
  }

  async execute(input: {
    name: string;
    organizationId: string;
    projectId: string;
    taskId?: string;
    principal: ExecutionPrincipal;
    arguments: unknown;
    approvalGranted?: boolean;
    signal?: AbortSignal;
  }): Promise<ToolExecutionResult> {
    const tool = this.tools.get(input.name);
    if (!tool) throw new Error("Unknown tool");
    if (!tool.validateInput(input.arguments)) throw new Error("Tool arguments failed schema validation");
    const decision = authorize(input.principal, {
      projectId: input.projectId,
      capability: tool.capability,
      risk: tool.risk,
      requiresApproval: tool.requiresApproval,
    }, input.approvalGranted ?? false);
    if (!decision.allowed) throw new Error(`Tool execution denied: ${decision.reason}`);

    if (input.signal?.aborted) throw input.signal.reason ?? new Error("Task cancelled");
    const controller = new AbortController();
    const signal = input.signal ? AbortSignal.any([input.signal, controller.signal]) : controller.signal;
    let timeoutHandle: ReturnType<typeof setTimeout>;
    const deadline = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        const error = new Error("Tool execution timed out");
        controller.abort(error);
        reject(error);
      }, tool.timeoutMilliseconds);
    });
    let onAbort: (() => void) | undefined;
    const cancelled = new Promise<never>((_, reject) => {
      if (!input.signal) return;
      onAbort = () => reject(input.signal?.reason ?? new Error("Task cancelled"));
      input.signal.addEventListener("abort", onAbort, { once: true });
    });
    const started = Date.now();
    try {
      const output = await Promise.race([tool.execute(input.arguments, signal, { organizationId: input.organizationId, projectId: input.projectId, taskId: input.taskId, principal: input.principal }), deadline, cancelled]);
      let serialized: string;
      try { serialized = JSON.stringify(output); }
      catch { throw new Error("Tool output is not JSON-serializable"); }
      if (Buffer.byteLength(serialized ?? "null", "utf8") > tool.maxOutputBytes) {
        throw new Error("Tool output exceeded configured size limit");
      }
      return { tool: tool.name, output, durationMilliseconds: Date.now() - started };
    } finally {
      clearTimeout(timeoutHandle!);
      if (onAbort && input.signal) input.signal.removeEventListener("abort", onAbort);
    }
  }
}
