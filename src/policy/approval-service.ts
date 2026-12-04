import type { ApprovalRepository, ApprovalRequestRecord } from "./approval-repository.js";

export class ApprovalService {
  constructor(private readonly repository: ApprovalRepository) {}

  request(input: { projectId: string; taskId: string; action: string; reason: string; requestedBy: string; proposal?: unknown }): Promise<ApprovalRequestRecord> {
    if (![input.projectId, input.taskId, input.action, input.reason, input.requestedBy].every((value) => value.trim())) {
      throw new Error("Project, task, action, reason and requester are required");
    }
    if (input.proposal !== undefined) {
      let serialized: string;
      try { serialized = JSON.stringify(input.proposal); } catch { throw new Error("Approval proposal must be JSON-serializable"); }
      if (!serialized || serialized.length > 64_000) throw new Error("Approval proposal exceeds the 64 KiB limit");
    }
    return this.repository.request(input);
  }

  decide(input: { projectId: string; approvalId: string; decision: "approved" | "rejected"; decidedBy: string }): Promise<ApprovalRequestRecord> {
    if (![input.projectId, input.approvalId, input.decidedBy].every((value) => value.trim())) {
      throw new Error("Project, approval and decision actor are required");
    }
    return this.repository.decide(input);
  }

  isApprovedForAction(projectId: string, taskId: string, approvalId: string, action: string): Promise<boolean> {
    if (![projectId, taskId, approvalId, action].every((value) => value.trim())) throw new Error("Project, task, approval and action are required");
    return this.repository.isApprovedForAction(projectId, taskId, approvalId, action);
  }

  listPending(projectId: string): Promise<ApprovalRequestRecord[]> {
    if (!projectId.trim()) throw new Error("projectId is required");
    return this.repository.listPending(projectId);
  }
}
