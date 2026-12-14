import type { Task } from "../domain/types.js";

export interface WorkerQueue {
  claimNext(workerId: string, leaseMilliseconds?: number): Promise<Task | null>;
  heartbeat(taskId: string, workerId: string, leaseMilliseconds?: number): Promise<boolean>;
  cancelRunning(taskId: string, projectId: string, actorId: string): Promise<boolean>;
  complete(taskId: string, workerId: string, output?: Record<string, unknown>): Promise<Task>;
  fail(taskId: string, workerId: string, error: string): Promise<Task>;
  recoverExpiredLeases(): Promise<number>;
}
