#!/usr/bin/env node
import process from "node:process";
import { randomUUID } from "node:crypto";

const base = (process.env.COMPANY_AGENT_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const args = process.argv.slice(2);
const jsonOutput = args.includes("--json");
const commandArgs = args.filter((arg) => arg !== "--json");
const token = process.env.CONTROL_PLANE_TOKEN;
if (!["help", "--help", "-h"].includes(commandArgs[0] ?? "") && (!token || token.length < 32)) {
  process.stderr.write("Set CONTROL_PLANE_TOKEN to the owner bearer token (minimum 32 characters).\n");
  process.exit(2);
}
const usage = () => {
  process.stdout.write(`Vectolith Company Agent

Usage:
  npm run agent -- status [--json]
  npm run agent -- projects [--json]
  npm run agent -- tasks <project-id> [--json]
  npm run agent -- task show <project-id> <task-id> [--json]
  npm run agent -- task create <project-id> <objective...>
  npm run agent -- task cancel <project-id> <task-id>
  npm run agent -- approvals <project-id> [--json]
  npm run agent -- approval <approve|reject> <project-id> <approval-id>

Environment:
  COMPANY_AGENT_URL       Control-plane URL (default http://127.0.0.1:3000)
  CONTROL_PLANE_TOKEN     Owner bearer token

Output:
  Human-readable summaries by default; pass --json for machine-readable output.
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
  const payload: any = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
  return payload;
}
function printJson(value: unknown) {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}
function rows(title: string, values: Array<Record<string, unknown>>, columns: Array<[string, (row: Record<string, unknown>) => string]>) {
  process.stdout.write(title + (values.length ? ` · ${values.length}\n` : " · empty\n"));
  if (jsonOutput) { printJson(values); return; }
  if (!values.length) return;
  const widths = columns.map(([heading, get]) => Math.min(48, Math.max(heading.length, ...values.map((row) => get(row).length))));
  const line = (row: Record<string, unknown> | null) => columns.map(([heading, get], i) => (row ? get(row) : heading).slice(0, widths[i]!).padEnd(widths[i]!)).join("  ");
  process.stdout.write(line(null) + "\n" + widths.map((width) => "─".repeat(width)).join("  ") + "\n");
  for (const row of values) process.stdout.write(line(row) + "\n");
}
function value(row: Record<string, unknown>, key: string): string {
  const result = row[key];
  return result === undefined || result === null ? "—" : String(result);
}
try {
  const [group, action, ...rest] = commandArgs;
  if (!group || group === "help" || group === "--help" || group === "-h") {
    usage();
  } else if (group === "status") {
    const [health, projects] = await Promise.all([request("/health"), request("/v1/projects")]);
    if (jsonOutput) printJson({ health, projects: projects.projects.length });
    else {
      process.stdout.write("VECTOLITH COMPANY AGENT\n");
      process.stdout.write(`Control plane  ${health.status === "ok" ? "online" : "degraded"}\n`);
      process.stdout.write(`Database       ${health.database ?? "unknown"}\n`);
      process.stdout.write(`Projects       ${projects.projects.length}\n`);
      if (health.checkedAt) process.stdout.write(`Checked        ${health.checkedAt}\n`);
    }
  } else if (group === "projects") {
    const projects = (await request("/v1/projects")).projects as Array<Record<string, unknown>>;
    rows("PROJECTS", projects, [["NAME", (r) => value(r, "name")], ["STATUS", (r) => value(r, "status")], ["ID", (r) => value(r, "id")]]);
  } else if (group === "tasks") {
    if (!action) throw new Error("Usage: tasks <project-id>");
    const tasks = (await request(`/v1/projects/${encodeURIComponent(action)}/tasks`)).tasks as Array<Record<string, unknown>>;
    rows("TASKS", tasks, [["TITLE", (r) => value(r, "title")], ["STATUS", (r) => value(r, "status")], ["ID", (r) => value(r, "id")]]);
  } else if (group === "task" && action === "show") {
    const [projectId, taskId] = rest;
    if (!projectId || !taskId) throw new Error("Usage: task show <project-id> <task-id>");
    const task = (await request(`/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`)).task;
    if (jsonOutput) printJson(task);
    else {
      process.stdout.write("TASK DETAIL\n");
      for (const [key, item] of Object.entries(task as Record<string, unknown>)) {
        process.stdout.write(`${key.padEnd(16)} ${typeof item === "string" ? item : JSON.stringify(item)}\n`);
      }
    }
  } else if (group === "task" && action === "create") {
    const [projectId, ...objectiveParts] = rest;
    const objective = objectiveParts.join(" ").trim();
    if (!projectId || !objective) throw new Error("Usage: task create <project-id> <objective...>");
    const result = await request(`/v1/projects/${encodeURIComponent(projectId)}/tasks`, {
      method: "POST",
      headers: { "idempotency-key": "cli-" + randomUUID() },
      body: JSON.stringify({ title: objective.slice(0, 240), objective }),
    });
    if (jsonOutput) printJson(result);
    else process.stdout.write(`Task submitted\nID      ${result.task?.id ?? "unknown"}\nStatus  ${result.task?.status ?? "queued"}\n`);
  } else if (group === "task" && action === "cancel") {
    const [projectId, taskId] = rest;
    if (!projectId || !taskId) throw new Error("Usage: task cancel <project-id> <task-id>");
    const result = await request(`/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/cancel`, { method: "POST" });
    if (jsonOutput) printJson(result);
    else process.stdout.write(`Cancellation accepted · ${result.task?.status ?? result.approval?.decision ?? "requested"}\n`);
  } else if (group === "approvals") {
    if (!action) throw new Error("Usage: approvals <project-id>");
    const approvals = (await request(`/v1/projects/${encodeURIComponent(action)}/approvals`)).approvals as Array<Record<string, unknown>>;
    rows("PENDING APPROVALS", approvals, [["ACTION", (r) => value(r, "action")], ["REASON", (r) => value(r, "reason")], ["ID", (r) => value(r, "id")]]);
  } else if (group === "approval" && (action === "approve" || action === "reject")) {
    const [projectId, approvalId] = rest;
    if (!projectId || !approvalId) throw new Error("Usage: approval <approve|reject> <project-id> <approval-id>");
    const result = await request(`/v1/projects/${encodeURIComponent(projectId)}/approvals/${encodeURIComponent(approvalId)}`, {
      method: "POST",
      body: JSON.stringify({ decision: action === "approve" ? "approved" : "rejected" }),
    });
    if (jsonOutput) printJson(result);
    else process.stdout.write(`Approval ${action === "approve" ? "approved" : "rejected"} · ${result.approval?.id ?? approvalId}\n`);
  } else {
    usage();
    throw new Error("Unknown command");
  }
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + "\n");
  process.exitCode = 1;
}
