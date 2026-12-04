export interface ApprovalRequestRecord {
  id: string;
  taskId: string;
  action: string;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  decision?: "approved" | "rejected";
  decidedBy?: string;
  decidedAt?: string;
}

export interface ApprovalRepository {
  request(input: { projectId: string; taskId: string; action: string; reason: string; requestedBy: string; proposal?: unknown }): Promise<ApprovalRequestRecord>;
  decide(input: { projectId: string; approvalId: string; decision: "approved" | "rejected"; decidedBy: string }): Promise<ApprovalRequestRecord>;
  listPending(projectId: string): Promise<ApprovalRequestRecord[]>;
  isApprovedForAction(projectId: string, taskId: string, approvalId: string, action: string): Promise<boolean>;
}
