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
- [ ] Clean-checkout typecheck and test run
- [ ] PostgreSQL integration tests and migration rollback/recovery tests

## Runtime and execution
- [ ] Durable worker queue with leases and heartbeats
- [ ] Crash recovery, retry policy, cancellation and idempotent tool execution
- [ ] Execution evidence records and immutable audit query API
- [ ] Tool registry, schemas, timeouts, output limits and sandbox boundaries
- [ ] Secret redaction and structured operational logging

## Intelligence
- [ ] Provider-neutral model interface
- [ ] Local model adapter (Ollama-compatible)
- [ ] Context assembly with authorization-before-retrieval
- [ ] Planning, task decomposition, verification and bounded replanning
- [ ] Cross-project reasoning with project isolation
- [ ] Explicit model/tool budgets and deterministic fallback behaviour

## Integrations
- [ ] GitHub read-only repository, issue, pull request and CI synchronization
- [ ] Webhook signature verification, replay protection and delivery deduplication
- [ ] Scoped GitHub write adapter for branches, commits and pull requests
- [ ] Human approval for destructive, external or high-impact operations

## Product interface and operations
- [ ] Authenticated API and session model
- [ ] Operator dashboard and approval inbox
- [ ] Health/readiness endpoints and graceful shutdown
- [ ] Backup/restore and schema upgrade procedures
- [ ] Deployment guide for free/self-hosted environments
- [ ] Security review, threat model and end-to-end acceptance suite

No capability is complete until implementation, automated tests and operational evidence exist.
