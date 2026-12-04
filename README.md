# Vectolith Company Agent

A central, persistent intelligence and execution system for Vectolith's projects. One agent identity operates across independently governed project contexts, combining company-wide knowledge with project-scoped permissions.

**Status: foundational scaffold.** This repository currently establishes architecture, contracts and initial database design. It is not yet a production-ready autonomous agent.

## Design principles

- One agent identity and shared organizational intelligence.
- Isolated project contexts and least-privilege execution.
- PostgreSQL-backed durable state and auditable memory.
- Provider-independent model and tool adapters.
- Event-driven synchronization from connected systems.
- Explicit authorization for consequential operations.
- Evidence-based status: intended, attempted and completed are distinct states.
- Zero-budget development: open-source software, local execution and legitimately free quotas only; no paid service is assumed.

## Initial architecture

| Area | Responsibility |
| --- | --- |
| Intelligence core | Context assembly, reasoning, planning and verification |
| Organization registry | Projects, repositories, dependencies and ownership |
| Memory | Attributed facts, decisions, observations and retrieval |
| Execution engine | Durable tasks, retries, cancellation and evidence |
| Integration layer | GitHub, webhooks, CI and external services |
| Policy layer | Project scopes, tool permissions and approvals |
| API | Authenticated control plane for clients and integrations |

## Repository layout

```
src/
  domain/       Shared domain contracts
  db/           PostgreSQL connection and persistence adapters
  registry/     Organization and project registry services
  execution/    Durable execution contracts
  policy/       Authorization and approval contracts
db/
  migrations/   PostgreSQL schema migrations
docs/
  ARCHITECTURE.md
  SECURITY.md
  ROADMAP.md
```

## Development

Requirements: Node.js 22 or newer and npm.

```bash
npm install
npm run typecheck
npm test
```

The current implementation includes a PostgreSQL adapter (`pg`) and in-memory service tests. PostgreSQL is optional for unit tests and required only for database-backed operation. Copy `.env.example` to `.env`, configure a local PostgreSQL database, then run `npm run migrate` to apply schema migrations. Create an organization through `OrganizationService` before registering projects. Never commit `.env` or credentials.

## Current scope and limitations

The current code provides organization/project persistence, policy primitives and task-state transitions. It does not yet connect to GitHub, run models, execute shell commands, deploy services, or provide a hosted API. Those capabilities must be implemented and tested incrementally. Do not configure production credentials or grant broad repository permissions to this scaffold.

See [Architecture](docs/ARCHITECTURE.md), [Security](docs/SECURITY.md), and [Roadmap](docs/ROADMAP.md).
