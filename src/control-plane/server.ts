import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import type { CompanyAgent } from "../app.js";
import { checkHealth } from "../health.js";

export interface ControlPlaneConfig { bearerToken: string; organizationId: string; }

function authorized(request: IncomingMessage, expected: string): boolean {
  const header = request.headers.authorization;
  if (!header?.startsWith("Bearer ")) return false;
  const supplied = Buffer.from(header.slice(7), "utf8");
  const secret = Buffer.from(expected, "utf8");
  return supplied.length === secret.length && timingSafeEqual(supplied, secret);
}

function send(response: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(body), "cache-control": "no-store", "x-content-type-options": "nosniff" });
  response.end(body);
}

export function createControlPlaneServer(agent: CompanyAgent, config: ControlPlaneConfig): Server {
  if (config.bearerToken.length < 32) throw new Error("CONTROL_PLANE_TOKEN must contain at least 32 characters");
  if (!config.organizationId.trim()) throw new Error("COMPANY_ORGANIZATION_ID is required");
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (request.method === "GET" && url.pathname === "/health") {
        const health = await checkHealth((agent as unknown as { pool?: import("pg").Pool }).pool ?? (() => { throw new Error("Health probe is not configured"); })() as never);
        send(response, health.status === "ok" ? 200 : 503, health);
        return;
      }
      if (!authorized(request, config.bearerToken)) {
        response.setHeader("www-authenticate", "Bearer");
        send(response, 401, { error: "Unauthorized" });
        return;
      }
      if (request.method === "GET" && url.pathname === "/v1/projects") {
        const projects = await agent.projects.list(config.organizationId);
        send(response, 200, { projects });
        return;
      }
      const taskMatch = /^\/v1\/projects\/([0-9a-f-]{36})\/tasks$/.exec(url.pathname);
      if (request.method === "GET" && taskMatch) {
        const project = await agent.projects.get(config.organizationId, taskMatch[1]!);
        if (!project) { send(response, 404, { error: "Project not found" }); return; }
        const tasks = await agent.tasks.list(project.id, 100);
        send(response, 200, { tasks });
        return;
      }
      send(response, 404, { error: "Not found" });
    } catch {
      if (!response.headersSent) send(response, 500, { error: "Internal server error" });
      else response.destroy();
    }
  });
}