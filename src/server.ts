import { createCompanyAgentFromEnvironment } from "./app.js";
import { createControlPlaneServer } from "./control-plane/server.js";

const bearerToken = process.env.CONTROL_PLANE_TOKEN;
const organizationId = process.env.COMPANY_ORGANIZATION_ID;
if (!bearerToken || !organizationId) throw new Error("CONTROL_PLANE_TOKEN and COMPANY_ORGANIZATION_ID are required");

const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? "3000");
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("PORT must be a valid TCP port");

const agent = createCompanyAgentFromEnvironment();
const server = createControlPlaneServer(agent, { bearerToken, organizationId });
server.listen(port, host, () => process.stdout.write("Company Agent control plane listening on " + host + ":" + port + "\n"));

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  process.stdout.write("Received " + signal + "; shutting down\n");
  server.close(async (error) => {
    try { await agent.close(); } finally { process.exit(error ? 1 : 0); }
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));