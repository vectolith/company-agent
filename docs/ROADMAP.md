# Roadmap

The project is not ready for unattended operation until every production-readiness gate is met and verified.

## Foundation and persistence
- [x] Define mission, boundaries and architecture
- [x] Domain contracts and task state machine
- [x] Deny-by-default authorization primitive
- [x] PostgreSQL connection and migration runner
- [x] Organization and project registry
- [x] Durable task repository and transactional transition audit
- [x] Organization-wide and project-scoped memory repositories
- [x] Approval request/decision persistence and task resumption
- [x] Application service composition
- [ ] Clean-checkout typecheck, test, production build and container build run (latest revision must pass CI)
- [x] PostgreSQL integration tests for isolation, leases, approvals and audit writes
- [ ] Migration rollback/recovery tests

## Runtime and execution
- [x] Durable worker queue with leases and heartbeats
- [x] Expired lease recovery and bounded retry counters
- [ ] Cancellation propagation and idempotent tool execution
- [ ] Execution evidence records and immutable audit query API
- [x] Tool registry, input validation, hard timeouts, output limits and policy gates
- [ ] OS-level sandbox boundaries and process isolation
- [ ] Secret redaction and structured operational logging

## Intelligence
- [x] Provider-neutral model interface
- [x] Local model adapter (Ollama-compatible)
- [x] Context assembly with authorization-before-retrieval
- [x] Single-step local-model planning and low-risk tool dispatch through durable task worker
- [ ] Task decomposition, result verification and bounded replanning
- [ ] Cross-project reasoning with project isolation
- [ ] Explicit model/tool budgets and deterministic fallback behaviour

## Integrations
- [x] Project-scoped GitHub repository, issue, pull-request and bounded file-read adapters
- [ ] Workflow-run and check-suite synchronization
- [ ] Webhook signature verification, replay protection and delivery deduplication
- [x] Approval-gated GitHub write adapter for branch creation, bounded file commits and pull requests
- [x] Durable approval verification bound to exact task, tool and argument digest
- [x] Project-scoped approval inbox and decision API with exact proposal resumption
- [ ] Operator UI

## Product interface and operations
- [x] Authenticated API for task submission, result retrieval and approvals with constant-time bearer token verification
- [ ] Session model, operator roles and token rotation
- [ ] Operator dashboard and approval inbox
- [x] Database health endpoint and graceful shutdown
- [x] Backup/restore scripts and operational runbook (restore rehearsal still required)
- [x] Self-hosted Docker Compose deployment baseline
- [ ] Production reverse-proxy/TLS hardening and deployment validation
- [ ] Security review, threat model and end-to-end acceptance suite

No capability is complete until implementation, automated tests and operational evidence exist.
