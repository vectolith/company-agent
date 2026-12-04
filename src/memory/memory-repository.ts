export type MemoryRecordType = "fact" | "decision" | "observation" | "plan" | "summary";

export interface MemoryRecord {
  id: string;
  organizationId: string;
  projectId: string | null;
  recordType: MemoryRecordType;
  content: string;
  sourceRef?: string;
  confidence?: number;
  verifiedAt?: string;
  createdAt: string;
}

export interface CreateMemoryInput {
  organizationId: string;
  projectId?: string | null;
  actorId?: string;
  recordType: MemoryRecordType;
  content: string;
  sourceRef?: string;
  confidence?: number;
  verified?: boolean;
}

export interface MemoryRepository {
  create(input: CreateMemoryInput): Promise<MemoryRecord>;
  retrieve(input: { organizationId: string; projectId?: string | null; limit?: number }): Promise<MemoryRecord[]>;
}
