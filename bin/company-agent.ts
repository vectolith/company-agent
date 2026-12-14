#!/usr/bin/env node
import process from "node:process";
import { randomUUID } from "node:crypto";

const base = (process.env.COMPANY_AGENT_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const args = process.argv.slice(2);
const token = process.env.CONTROL_PLANE_TOKEN;
if (!["help", "--help", "-h"].includes(args[0] ?? "") && (!token || token.length < 32)) {
  process.stderr.write("Set CONTROL_PLANE_TOKEN to the owner bearer token (minimum 32 characters).\n");
  process.exit(2);
}
const usage = () => {
  process.stdout.write(`Vectolith Company Agent CLI

Usage:
  npm run agent -- status
  npm run agent -- projects
  npm run agent -- tasks <project-id>
  npm run agent -- task show <project-id> <task-id>
  npm run agent -- task create <project-id> <objective...>
  npm run agent -- task cancel <project-id> <task-id>
  npm run agent -- approvals <project-id>
  npm run agent -- approval <approve|reject> <project-id> <approval-id>

Environment:
  COMPANY_AGENT_URL       Control-plane URL (default http://127.0.0.1:3000)
  CONTROL_PLANE_TOKEN     Owner bearer token
`);
};
async function request(path: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}) {
  const response = await fetch(base + path, {
    method: init.method,
    body: init.body,
    headers: {
      authorization: "Bearer " + token,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
  return payload;
}
function print(value: unknown) {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}
try {
  const [group, action, ...rest] = args;
  if (!group || group === "help" || group === "--help" || group === "-h") {
    usage();
  } else if (group === "status") {
    const [health, projects] = await Promise.all([request("/health"), request("/v1/projects")]);
    print({ health, projects: projects.projects.length });
  } else if (group === "projects") {
    print((await request("/v1/projects")).projects);
  } else if (group === "tasks") {
    if (!action) throw new Error("Usage: tasks <project-id>");
    print((await request(`/v1/projects/${encodeURIComponent(action)}/tasks`)).tasks);
  } else if (group === "task" && action === "show") {
    const [projectId, taskId] = rest;
    if (!projectId || !taskId) throw new Error("Usage: task show <project-id> <task-id>");
    print((await request(`/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`)).task);
  } else if (group === "task" && action === "create") {
    const [projectId, ...objectiveParts] = rest;
    const objective = objectiveParts.join(" ").trim();
    if (!projectId || !objective) throw new Error("Usage: task create <project-id> <objective...>");
    const task = await request(`/v1/projects/${encodeURIComponent(projectId)}/tasks`, {
      method: "POST",
      headers: { "idempotency-key": "cli-" + randomUUID() },
      body: JSON.stringify({ title: objective.slice(0, 240), objective }),
    });
    print(task);
  } else if (group === "task" && action === "cancel") {
    const [projectId, taskId] = rest;
    if (!projectId || !taskId) throw new Error("Usage: task cancel <project-id> <task-id>");
    print(await request(`/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/cancel`, { method: "POST" }));
  } else if (group === "approvals") {
    if (!action) throw new Error("Usage: approvals <project-id>");
    print((await request(`/v1/projects/${encodeURIComponent(action)}/approvals`)).approvals);
  } else if (group === "approval" && (action === "approve" || action === "reject")) {
    const [projectId, approvalId] = rest;
    if (!projectId || !approvalId) throw new Error("Usage: approval <approve|reject> <project-id> <approval-id>");
    print(await request(`/v1/projects/${encodeURIComponent(projectId)}/approvals/${encodeURIComponent(approvalId)}`, {
      method: "POST",
      body: JSON.stringify({ decision: action === "approve" ? "approved" : "rejected" }),
    }));
  } else {
    usage();
    throw new Error("Unknown command");
  }
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + "\n");
  process.exitCode = 1;
}
