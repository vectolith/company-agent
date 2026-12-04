# Roadmap

## Stage 0 — Repository foundation
- [x] Define project mission and boundaries
- [x] Establish domain contracts
- [x] Establish task state machine
- [x] Establish deny-by-default authorization primitive
- [x] Add initial unit tests
- [ ] Run CI and verify the scaffold in a clean checkout

## Stage 1 — Persistence and registry
- [ ] PostgreSQL migrations and migration runner
- [ ] Organization and project registry
- [ ] Repository and integration records
- [ ] Durable task and audit-event storage

## Stage 2 — Organizational memory
- [ ] Attributed memory records
- [ ] Decision and observation types
- [ ] Project-scoped retrieval
- [ ] Provenance and confidence tracking

## Stage 3 — Execution
- [ ] Durable worker queue
- [ ] Leases, retries and cancellation
- [ ] Approval workflow
- [ ] Tool registry and adapter contracts
- [ ] Execution evidence and replay protection

## Stage 4 — Integrations
- [ ] GitHub read-only synchronization
- [ ] Webhook ingestion and signature validation
- [ ] CI status and deployment observations
- [ ] Bounded repository write operations

## Stage 5 — Intelligence and interface
- [ ] Provider-independent model orchestration
- [ ] Context assembly and planning
- [ ] Cross-project reporting
- [ ] Authenticated API and operator dashboard

No stage should be represented as complete until implementation and automated evidence exist.
