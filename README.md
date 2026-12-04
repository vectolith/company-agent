# Vectolith Company Agent

A standalone, persistent company intelligence and execution platform. One agent identity operates across independently governed project contexts, combining shared organizational knowledge with project-scoped permissions.

**Current status: production hardening in progress; not approved for production deployment.** Organization and project registry, PostgreSQL persistence, scoped memory, durable task transitions, approval records, audit writes, worker leases, local Ollama inference adapter, authorization-first context assembly and a bounded policy-enforced tool registry have been implemented. The platform is not yet ready for unattended autonomous operation.

## Design principles

- One persistent agent identity and shared organizational memory.
- Isolated project contexts and least-privilege execution.
- PostgreSQL-backed durable state and auditable decisions.
- Provider-independent model and tool adapters.
- Explicit approval for consequential operations.
- Evidence-based status: intended, attempted and verified are distinct.
- Zero-budget operation: open-source software, local execution and legitimate free quotas only.

## Architecture

| Area | Responsibility |
| --- | --- |
| Intelligence core | Context assembly, reasoning, planning and verification |
| Registry | Organizations, projects and repository references |
| Memory | Attributed company-wide and project-specific knowledge |
| Execution | Durable tasks, retries, cancellation and evidence |
| Integrations | GitHub, webhooks, CI and external systems |
| Policy | Project scopes, capabilities and approval gates |
| Control plane | Authenticated API and operator interface |

## Repository layout

```
src/
  db/           PostgreSQL connection
  domain/       Shared domain contracts
  execution/    Task state machine, leased workers, task processor, tool registry and persistence
  memory/       Scoped memory services and persistence
  policy/       Authorization and approval workflow
  registry/     Organization and project registry
  control-plane/ Authenticated HTTP API
  integrations/github/ Project-scoped GitHub reads, CI status and approval-gated PR adapters
  app.ts        Application service composition
  server.ts     Authenticated control-plane entrypoint
  worker.ts     Standalone durable task worker
  health.ts     Database health probe
  models/       Provider contract and local Ollama adapter
  intelligence/ Authorized context assembly
db/migrations/  Versioned PostgreSQL schema
docs/           Architecture, security and roadmap
scripts/        Operational scripts
test/           Automated unit tests
```

## Local development

Requirements: Node.js 22+, npm and PostgreSQL for database-backed operation. Docker Compose is provided for self-hosted local deployment.

```bash
npm install
npm run check
cp .env.example .env
# Set DATABASE_URL to a local PostgreSQL database.
npm run migrate
```

Unit tests use in-memory repositories and do not require a running database. The PostgreSQL adapter uses the open-source `pg` driver. Never commit `.env` or credentials.

Create an organization with `OrganizationService`, then register projects under that organization. Construct the application services with `createCompanyAgentFromEnvironment()`.

## Self-hosted container deployment

Copy `.env.example` to `.env`, set a strong `CONTROL_PLANE_TOKEN` (at least 32 characters), `POSTGRES_PASSWORD`, `AGENT_MODEL`, and the UUID in `COMPANY_ORGANIZATION_ID`. Start Ollama with `docker compose up -d ollama`, pull the exact model tag with `docker compose exec ollama ollama pull "$AGENT_MODEL"`, then run `docker compose up --build -d`. The API is bound to `127.0.0.1:3000`; place a TLS-terminating reverse proxy in front of it before remote access. Migrations run before the API starts. A separate worker processes durable tasks. Keep `.env` private and back up the PostgreSQL and Ollama volumes.

## Not yet production-ready

The control plane is protected by a static bearer token and supports project-scoped task submission, task listing and approval decisions. A separate worker uses a configured local Ollama model. Low-risk tools execute automatically; elevated-risk proposals are persisted and paused until an operator approves the exact task-bound action, after which the worker resumes that saved proposal. GitHub reads and approval-gated branch/commit/pull-request creation are restricted to repositories registered to a project. File reads are size-bounded; PR proposals require durable task-bound approval and use compensating branch cleanup on failure. This is not yet a production sandbox or a complete autonomous engineering agent. Do not enable unattended write operations. Production release remains blocked pending repeatable CI, external security review, backup/restore rehearsal, operational monitoring, worker fault-injection tests and end-to-end task execution tests.

See [Architecture](docs/ARCHITECTURE.md), [Security](docs/SECURITY.md), [Operations](docs/OPERATIONS.md) and [Roadmap](docs/ROADMAP.md).
