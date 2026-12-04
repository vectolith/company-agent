export type RiskLevel = "low" | "moderate" | "high" | "critical";

export interface ExecutionPrincipal {
  subjectId: string;
  projectIds: ReadonlySet<string>;
  capabilities: ReadonlySet<string>;
}

export interface ExecutionRequest {
  projectId: string;
  capability: string;
  risk: RiskLevel;
  requiresApproval: boolean;
}

/**
 * Deny by default. Approval is an additional gate, never a substitute
 * for project scope or capability authorization.
 */
export function authorize(
  principal: ExecutionPrincipal,
  request: ExecutionRequest,
  approvalGranted = false,
): { allowed: boolean; reason: string } {
  if (!principal.projectIds.has(request.projectId)) {
    return { allowed: false, reason: "Project scope not granted" };
  }

  if (!principal.capabilities.has(request.capability)) {
    return { allowed: false, reason: "Capability not granted" };
  }

  if (request.risk === "critical" && !request.requiresApproval) {
    return { allowed: false, reason: "Critical actions must require approval" };
  }

  if (request.requiresApproval && !approvalGranted) {
    return { allowed: false, reason: "Explicit approval required" };
  }

  return { allowed: true, reason: "Authorized by project scope and capability policy" };
}
