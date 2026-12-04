# Vectolith Company Agent

A standalone, persistent company intelligence and execution platform. One agent identity operates across independently governed project contexts, combining shared organizational knowledge with project-scoped permissions.

**Current status: core foundation under active implementation.** Organization and project registry, PostgreSQL persistence, scoped memory, durable task transitions, approval records, audit writes, worker leases, local Ollama inference adapter, authorization-first context assembly and a bounded policy-enforced tool registry have been implemented. The platform is not yet ready for unattended autonomous operation.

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
  execution/    Task state machine, leased workers, tool registry and persistence
  memory/       Scoped memory services and persistence
  policy/       Authorization and approval workflow
  registry/     Organization and project registry
  app.ts        Application service composition
  health.ts     Database health probe
  models/       Provider contract and local Ollama adapter
  intelligence/ Authorized context assembly
db/migrations/  Versioned PostgreSQL schema
docs/           Architecture, security and roadmap
scripts/        Operational scripts
test/           Automated unit tests
```

## Local development

Requirements: Node.js 22+, npm and PostgreSQL for database-backed operation.

```bash
npm install
npm run check
cp .env.example .env
# Set DATABASE_URL to a local PostgreSQL database.
npm run migrate
```

Unit tests use in-memory repositories and do not require a running database. The PostgreSQL adapter uses the open-source `pg` driver. Never commit `.env` or credentials.

Create an organization with `OrganizationService`, then register projects under that organization. Construct the application services with `createCompanyAgentFromEnvironment()`.

## Not yet production-ready

The worker lease and tool-registry foundations exist, but the full agent runtime, GitHub integration, authenticated API, operator UI, deployment automation and end-to-end PostgreSQL tests remain outstanding. The tool registry is a controlled execution boundary, not yet a production sandbox. Do not grant broad repository permissions or run unattended write operations until those controls and tests are implemented.

See [Architecture](docs/ARCHITECTURE.md), [Security](docs/SECURITY.md) and [Roadmap](docs/ROADMAP.md).
