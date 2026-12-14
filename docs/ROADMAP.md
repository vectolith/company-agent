# Roadmap

The agent is a private owner-operated system for working across Vectolith projects. It is not a public product or multi-tenant service. Unattended operation remains blocked until the relevant safety and reliability gates are implemented and verified.

## Foundation and persistence
- [x] Define mission, boundaries and architecture
- [x] Domain contracts and task state machine
- [x] Deny-by-default authorization primitive
- [x] PostgreSQL connection and migration runner
- [x] Company and project registry
- [x] Durable task repository and transactional transition audit
- [x] Company-wide and project-scoped memory repositories
- [x] Approval request/decision persistence and task resumption
- [x] Application service composition
- [ ] Clean-checkout typecheck, test, production build and container build run (latest revision must pass CI)
- [x] PostgreSQL integration tests for isolation, leases, approvals and audit writes
- [ ] Migration rollback/recovery tests

## Runtime and execution
- [x] Durable worker queue with leases and heartbeats
- [x] Expired lease recovery and bounded retry counters
- [ ] Cancellation propagation for running tools and idempotent tool execution
- [x] Safe owner cancellation for queued and approval-waiting tasks
- [ ] Execution evidence records and immutable audit query API
- [x] Tool registry, input validation, hard timeouts, output limits and policy gates
- [ ] OS-level sandbox boundaries and process isolation
- [x] Secret redaction and structured operational logging (pattern-based; not comprehensive DLP)

## Intelligence
- [x] Provider-neutral model interface
- [x] Local model adapter (Ollama-compatible)
- [x] Context assembly with authorization-before-retrieval
- [x] Bounded multi-step local-model planning and tool dispatch through durable task worker
- [ ] Task decomposition, result verification and bounded replanning
- [ ] Cross-project reasoning with project isolation
- [ ] Explicit model/tool budgets and deterministic fallback behaviour

## Project integrations
- [x] Project-scoped GitHub repository, issue, pull-request and bounded file-read adapters
- [x] Read-only workflow-run and commit check-run status queries
- [ ] Webhook-driven synchronization and delivery deduplication
- [x] Approval-gated GitHub write adapter for branch creation, bounded file commits and pull requests
- [x] Durable approval verification bound to exact task, tool and argument digest
- [x] Project-scoped approval inbox and decision API with exact proposal resumption
- [ ] Additional project-system adapters based on actual working needs

## Private owner interface and operations
- [x] Private authenticated API for project registration, task submission, results, memory and approval decisions
- [x] Responsive owner dashboard served by the private control plane (automated verification pending)
- [x] Terminal CLI for status, projects, task submission/details/cancellation and approval decisions (automated verification pending)
- [ ] Credential rotation and revocation procedure
- [x] Database health endpoint and graceful shutdown
- [x] Backup/restore scripts and operational runbook (restore rehearsal still required)
- [x] Self-hosted Docker Compose deployment baseline
- [ ] Private remote-access TLS hardening and deployment validation
- [ ] Security review, threat model and end-to-end acceptance suite

No capability is complete until implementation, automated tests and operational evidence exist.
