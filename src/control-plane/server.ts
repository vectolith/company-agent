import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import type { CompanyAgent } from "../app.js";

export interface ControlPlaneConfig { bearerToken: string; organizationId: string; }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  if (!request.headers["content-type"]?.toLowerCase().startsWith("application/json")) throw new Error("Content-Type must be application/json");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 16_384) throw new Error("Request body exceeds 16 KiB");
    chunks.push(buffer);
  }
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("JSON body must be an object");
  return value as Record<string, unknown>;
}

function parseMemoryInput(body: Record<string, unknown>): { recordType: "fact" | "decision" | "observation" | "plan" | "summary"; content: string; sourceRef?: string; confidence?: number; verified?: boolean } | null {
  const types = new Set(["fact", "decision", "observation", "plan", "summary"]);
  if (typeof body.recordType !== "string" || !types.has(body.recordType) ||
      typeof body.content !== "string" || !body.content.trim() || body.content.length > 30_000) return null;
  if (body.sourceRef !== undefined && (typeof body.sourceRef !== "string" || body.sourceRef.length > 500)) return null;
  if (body.confidence !== undefined && (typeof body.confidence !== "number" || body.confidence < 0 || body.confidence > 1)) return null;
  if (body.verified !== undefined && typeof body.verified !== "boolean") return null;
  return {
    recordType: body.recordType as "fact" | "decision" | "observation" | "plan" | "summary",
    content: body.content.trim(),
    ...(typeof body.sourceRef === "string" ? { sourceRef: body.sourceRef } : {}),
    ...(typeof body.confidence === "number" ? { confidence: body.confidence } : {}),
    ...(typeof body.verified === "boolean" ? { verified: body.verified } : {}),
  };
}

export function createControlPlaneServer(agent: CompanyAgent, config: ControlPlaneConfig): Server {
  if (config.bearerToken.length < 32) throw new Error("CONTROL_PLANE_TOKEN must contain at least 32 characters");
  if (!config.organizationId.trim()) throw new Error("COMPANY_ORGANIZATION_ID is required");
  const failedAuth = new Map<string, { count: number; resetAt: number }>();
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/dashboard")) {
        const html = await readFile(new URL("../../web/index.html", import.meta.url), "utf8");
        response.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-length": Buffer.byteLength(html), "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'" });
        response.end(html);
        return;
      }
      if (request.method === "GET" && url.pathname === "/health") {
        const health = await agent.health();
        send(response, health.status === "ok" ? 200 : 503, health);
        return;
      }
      const remote = request.socket.remoteAddress ?? "unknown";
      const now = Date.now();
      if (failedAuth.size > 10_000) {
        for (const [ip, entry] of failedAuth) if (entry.resetAt <= now) failedAuth.delete(ip);
      }
      const attempts = failedAuth.get(remote);
      if (attempts && attempts.resetAt <= now) failedAuth.delete(remote);
      const current = failedAuth.get(remote);
      if (current && current.count >= 10) {
        send(response, 429, { error: "Too many authentication attempts" });
        return;
      }
      if (!authorized(request, config.bearerToken)) {
        const state = current ?? { count: 0, resetAt: now + 60_000 };
        state.count += 1;
        failedAuth.set(remote, state);
        response.setHeader("www-authenticate", "Bearer");
        send(response, 401, { error: "Unauthorized" });
        return;
      }
      failedAuth.delete(remote);
      if (request.method === "GET" && url.pathname === "/v1/memory") {
        const limit = Number(url.searchParams.get("limit") ?? "100");
        if (!Number.isInteger(limit) || limit < 1 || limit > 200) { send(response, 400, { error: "limit must be an integer from 1 to 200" }); return; }
        send(response, 200, { memories: await agent.memory.recall({ organizationId: config.organizationId, limit }) });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v1/memory") {
        const memoryInput = parseMemoryInput(await readJson(request));
        if (!memoryInput) { send(response, 400, { error: "Invalid memory record" }); return; }
        const memory = await agent.memory.remember({ organizationId: config.organizationId, actorId: "control-plane-operator", ...memoryInput });
        send(response, 201, { memory });
        return;
      }
      if (request.method === "GET" && url.pathname === "/v1/projects") {
        send(response, 200, { projects: await agent.projects.list(config.organizationId) });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v1/projects") {
        const body = await readJson(request);
        if (typeof body.name !== "string" || !body.name.trim() || body.name.length > 120) {
          send(response, 400, { error: "name must be 1–120 characters" });
          return;
        }
        if (body.description !== undefined && (typeof body.description !== "string" || body.description.length > 4_000)) {
          send(response, 400, { error: "description must be at most 4000 characters" });
          return;
        }
        if (body.repositoryUrls !== undefined && (!Array.isArray(body.repositoryUrls) || body.repositoryUrls.length > 100 || !body.repositoryUrls.every((value) => typeof value === "string" && value.length <= 500))) {
          send(response, 400, { error: "repositoryUrls must be an array of at most 100 GitHub HTTPS URLs" });
          return;
        }
        const project = await agent.projects.register({ organizationId: config.organizationId, actorId: "control-plane-operator", name: body.name.trim(), ...(typeof body.description === "string" ? { description: body.description } : {}), ...(Array.isArray(body.repositoryUrls) ? { repositoryUrls: body.repositoryUrls as string[] } : {}) });
        send(response, 201, { project });
        return;
      }
      const projectMatch = /^\/v1\/projects\/([0-9a-f-]{36})(?:\/(tasks|approvals|memory)(?:\/([0-9a-f-]{36})(?:\/(cancel))?)?)?$/.exec(url.pathname);
      if (projectMatch && !UUID.test(projectMatch[1]!)) {
        send(response, 400, { error: "Invalid project ID" });
        return;
      }
      if (projectMatch) {
        const projectId = projectMatch[1]!;
        const project = await agent.projects.get(config.organizationId, projectId);
        if (!project) {
          send(response, 404, { error: "Project not found" });
          return;
        }
        const resource = projectMatch[2];
        const nestedId = projectMatch[3];
        const taskAction = projectMatch[4];
        if (nestedId && !UUID.test(nestedId)) {
          send(response, 400, { error: "Invalid task or approval ID" });
          return;
        }
        if (request.method === "POST" && resource === "tasks" && nestedId && taskAction === "cancel") {
          const task = await agent.tasks.get(project.id, nestedId);
          if (!task) { send(response, 404, { error: "Task not found" }); return; }
          if (task.status === "running") {
            const cancelled = await agent.workers.cancelRunning(task.id, project.id, "control-plane-operator");
            if (!cancelled) {
              const current = await agent.tasks.get(project.id, nestedId);
              send(response, 409, { error: "Task changed state before cancellation could be applied", status: current?.status ?? "missing" });
              return;
            }
            send(response, 200, { task: await agent.tasks.get(project.id, nestedId), cancellation: "signalled_to_worker" });
            return;
          }
          if (task.status !== "queued" && task.status !== "awaiting_approval") {
            send(response, 409, { error: "Task is not cancellable in its current state", status: task.status });
            return;
          }
          if (task.status === "awaiting_approval") {
            const pending = await agent.approvals.listPending(project.id);
            const approval = pending.find((item) => item.taskId === nestedId);
            if (!approval) { send(response, 409, { error: "Approval-waiting task has no matching pending approval" }); return; }
            const decision = await agent.approvals.decide({
              projectId: project.id,
              approvalId: approval.id,
              decision: "rejected",
              decidedBy: "control-plane-operator",
            });
            const cancelled = await agent.tasks.get(project.id, nestedId);
            send(response, 200, { task: cancelled, approval: decision });
            return;
          }
          const cancelled = await agent.tasks.transition({
            projectId: project.id,
            taskId: nestedId,
            from: task.status,
            to: "cancelled",
            actorId: "control-plane-operator",
            details: { reason: "operator_requested" },
          });
          send(response, 200, { task: cancelled });
          return;
        }
        if (request.method === "GET" && resource === "tasks" && nestedId && !taskAction) {
          const details = await agent.tasks.getDetails(project.id, nestedId);
          if (!details) { send(response, 404, { error: "Task not found" }); return; }
          send(response, 200, { task: details });
          return;
        }
        if (request.method === "GET" && url.pathname === "/v1/projects/" + projectId + "/memory") {
          const memories = await agent.memory.recall({ organizationId: config.organizationId, projectId, limit: 200 });
          send(response, 200, { memories });
          return;
        }
        if (request.method === "POST" && url.pathname === "/v1/projects/" + projectId + "/memory") {
          const memoryInput = parseMemoryInput(await readJson(request));
          if (!memoryInput) { send(response, 400, { error: "Invalid memory record" }); return; }
          const memory = await agent.memory.remember({ organizationId: config.organizationId, projectId, actorId: "control-plane-operator", ...memoryInput });
          send(response, 201, { memory });
          return;
        }
        if (request.method === "GET" && resource === "tasks" && !nestedId) {
          send(response, 200, { tasks: await agent.tasks.list(project.id, 100) });
          return;
        }
        if (request.method === "POST" && resource === "tasks" && !nestedId) {
          const body = await readJson(request);
          if (typeof body.title !== "string" || !body.title.trim() || body.title.length > 240) {
            send(response, 400, { error: "title must be 1–240 characters" });
            return;
          }
          const objective = typeof body.objective === "string" ? body.objective.trim() : body.title.trim();
          if (!objective || objective.length > 12_000) {
            send(response, 400, { error: "objective must be 1–12000 characters" });
            return;
          }
          const key = request.headers["idempotency-key"];
          if (Array.isArray(key) || (key && (key.length > 200 || !/^[a-zA-Z0-9._:-]+$/.test(key)))) {
            send(response, 400, { error: "Invalid Idempotency-Key" });
            return;
          }
          const task = await agent.tasks.create({
            projectId,
            actorId: "control-plane-operator",
            title: body.title.trim(),
            description: objective,
            input: { objective },
            ...(key ? { idempotencyKey: key } : {}),
          });
          send(response, 202, { task });
          return;
        }
        if (request.method === "GET" && resource === "approvals" && !nestedId) {
          send(response, 200, { approvals: await agent.approvals.listPending(project.id) });
          return;
        }
        if (request.method === "POST" && resource === "approvals" && nestedId) {
          if (!UUID.test(nestedId)) {
            send(response, 400, { error: "Invalid approval ID" });
            return;
          }
          const body = await readJson(request);
          if (body.decision !== "approved" && body.decision !== "rejected") {
            send(response, 400, { error: "decision must be approved or rejected" });
            return;
          }
          const approval = await agent.approvals.decide({
            projectId,
            approvalId: nestedId,
            decision: body.decision,
            decidedBy: "control-plane-operator",
          });
          send(response, 200, { approval });
          return;
        }
      }
      send(response, 404, { error: "Not found" });
    } catch (error) {
      if (!response.headersSent) {
        const message = error instanceof Error ? error.message : "";
        const status = error instanceof SyntaxError || /Content-Type|Request body|JSON body|JSON|Invalid|must be/.test(message) ? 400 : 500;
        send(response, status, { error: status === 400 ? message : "Internal server error" });
      } else response.destroy();
    }
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 20_000;
  server.keepAliveTimeout = 5_000;
  return server;
}
