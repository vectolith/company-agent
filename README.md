# Vectolith Company Agent

A private, company-wide autonomous agent for Vectolith. It works on the owner's projects and repositories: understanding project state, planning and executing engineering work, maintaining durable context, coordinating tasks and reporting verified outcomes. It is an internal working agent, not a public product, customer-facing SaaS, or multi-tenant platform.

**Current status: production hardening in progress; not approved for unattended production operation.** Organization and project registry, PostgreSQL persistence, scoped memory, durable task transitions, approval records, audit writes, worker leases, local Ollama inference adapter, authorization-first context assembly and a bounded policy-enforced tool registry have been implemented.

## Operating model

- One private agent identity acting for the Vectolith owner.
- Shared company context, with isolated project-specific context and permissions.
- Projects and repositories are registered dynamically; no hardcoded project catalogue.
- Durable tasks, retries, cancellation, approval gates and execution evidence.
- Direct work against connected project repositories and their source-of-truth systems.
- Owner-controlled credentials and explicit approval for consequential actions.
- Zero-budget operation: open-source software, local execution and legitimate free quotas only.

## Architecture

| Area | Responsibility |
| --- | --- |
| Intelligence core | Context assembly, reasoning, planning and verification |
| Registry | Company and project records, repository references |
| Memory | Attributed company-wide and project-specific knowledge |
| Execution | Durable tasks, retries, cancellation and evidence |
| Integrations | GitHub, CI and other project systems |
| Policy | Project scopes, capabilities and approval gates |
| Control plane | Private owner-operated API and approval interface |

## Repository layout

```
src/
  db/           PostgreSQL connection
  domain/       Shared domain contracts
  execution/    Task state machine, leased workers, task processor, tool registry and persistence
  memory/       Scoped memory services and persistence
  policy/       Authorization and approval workflow
  registry/     Company and project registry
  control-plane/ Private authenticated API
  integrations/github/ Project-scoped GitHub reads, CI status and approval-gated PR adapters
  app.ts        Application service composition
  server.ts     Control-plane entrypoint
  worker.ts     Standalone durable task worker
  health.ts     Database health probe
  models/       Provider contract and local Ollama adapter
  intelligence/ Authorized context assembly
db/migrations/  Versioned PostgreSQL schema
docs/           Architecture, security and roadmap
scripts/        Operational scripts
test/           Automated unit and integration tests
```

## Local development

Requirements: Node.js 26+, npm and PostgreSQL for database-backed operation. Docker Compose is provided for self-hosted operation.

```bash
npm install
npm run check
cp .env.example .env
# Set DATABASE_URL to a local PostgreSQL database.
npm run migrate
```

Unit tests use in-memory repositories and do not require a running database. The PostgreSQL adapter uses the open-source `pg` driver. Never commit `.env` or credentials.

Register projects under the company organization. The agent discovers its working scope from these records rather than a fixed project list.

## Owner interfaces

The control plane serves a responsive owner dashboard at `http://127.0.0.1:3000/` (also `/dashboard`). It uses the same API, project registry, task queue and approval records as the worker. On first load, choose **Connect**, enter the control-plane URL and paste `CONTROL_PLANE_TOKEN`. The token is kept in the browser tab's session storage and is not embedded in the built assets. Keep the service on loopback or behind a trusted TLS proxy; do not expose the token or dashboard to an untrusted origin.

The dashboard currently supports:
- viewing registered projects, recent tasks and pending approvals;
- submitting an objective as a durable task to a selected project;
- registering a project;
- approving or rejecting pending actions; and
- cancelling queued or approval-waiting tasks. Running-task cancellation remains intentionally unavailable until worker cancellation propagation is implemented.

The terminal client uses the same control-plane endpoints. It prints compact, readable summaries by default; append `--json` to commands that support structured output:

```bash
export COMPANY_AGENT_URL=http://127.0.0.1:3000
export CONTROL_PLANE_TOKEN='your-owner-token'
npm run agent -- status
npm run agent -- projects
npm run agent -- tasks <project-id>
npm run agent -- task create <project-id> "Inspect the build failures and report evidence"
npm run agent -- task show <project-id> <task-id>
npm run agent -- approvals <project-id>
npm run agent -- approval approve <project-id> <approval-id>
npm run agent -- task cancel <project-id> <task-id>
```

Builds copy the dashboard asset into `dist/web`; the API serves it from the compiled application. The CLI is a thin Node.js client and does not create a separate agent runtime.

## Self-hosted operation

Copy `.env.example` to `.env`, set a strong `CONTROL_PLANE_TOKEN` (at least 32 characters), `POSTGRES_PASSWORD`, `AGENT_MODEL`, and the UUID in `COMPANY_ORGANIZATION_ID`. Start Ollama with `docker compose up -d ollama`, pull the exact model tag with `docker compose exec ollama ollama pull "$AGENT_MODEL"`, then run `docker compose up --build -d`. The API is bound to `127.0.0.1:3000`; keep it private. If remote owner access is required, put a TLS-terminating reverse proxy in front of it. Migrations run before the API starts. A separate worker processes durable tasks. Keep `.env` private and back up the PostgreSQL and Ollama volumes.

## Operational limitations

The control plane currently uses one owner-held static bearer token. It is not designed as a public account system or multi-customer identity service. The worker uses a configured local Ollama model. Low-risk tools execute automatically; elevated-risk proposals are persisted and paused until the owner approves the exact task-bound action. GitHub operations are restricted to repositories registered to a project. This is not yet a production sandbox or a fully verified autonomous engineering system. Do not enable unattended write operations until cancellation/idempotency, sandboxing, backup/restore rehearsal, worker fault-injection, monitoring and end-to-end task execution are verified.

See [Architecture](docs/ARCHITECTURE.md), [Security](docs/SECURITY.md), [Operations](docs/OPERATIONS.md) and [Roadmap](docs/ROADMAP.md).
