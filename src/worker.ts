import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createCompanyAgentFromEnvironment } from "./app.js";
import { AgentTaskWorker } from "./execution/agent-task-worker.js";

const modelName = process.env.AGENT_MODEL;
if (!modelName) throw new Error("AGENT_MODEL must name an installed local Ollama model");
const agent = createCompanyAgentFromEnvironment();
const workerId = "company-agent-" + randomUUID();
const worker = new AgentTaskWorker(agent.workers, agent.tasks, agent.runtime, agent.tools, agent.approvals, { workerId, modelName, logger: (entry) => process.stdout.write(JSON.stringify(entry) + "\n") });
let stopping = false;
let lastRecovery = 0;

async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  process.stdout.write("Worker received " + signal + "; draining current task\n");
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

try {
  while (!stopping) {
    if (Date.now() - lastRecovery > 15_000) {
      await agent.workers.recoverExpiredLeases();
      lastRecovery = Date.now();
    }
    const processed = await worker.processOne();
    if (!processed) await delay(1_000);
  }
} finally {
  await agent.close();
}
