# Architecture

## System boundary

The company agent is a private internal agent operated by the Vectolith owner. Its purpose is to work across the owner's projects and company operations, not to serve external customers. Product repositories and connected systems remain authoritative for their own source code, issues and release state. The agent stores references, observations, decisions and task evidence; it must not silently replace source-of-truth records.

## Context model

1. Company context: organization-wide strategy, standards and cross-project relationships.
2. Project context: project-specific architecture, repository state, decisions and work.
3. Task context: bounded inputs, authorized tools, outputs and evidence.

Projects are registered dynamically rather than compiled into the agent. Context assembly must apply authorization before retrieval. Shared memory does not imply shared execution permissions.

## Execution lifecycle

Tasks are durable state machines. A task is queued, running, optionally paused for owner approval, then succeeded, failed or cancelled. Failed tasks may be explicitly re-queued. Terminal success and cancellation are immutable.

Every tool call should record its actor, project scope, capability, input reference, result reference, timestamps and outcome. Secrets must be redacted before persistence.

## Owner authority and safety

The owner is the controlling principal. The current private control plane uses a single owner-held credential; it does not need customer tenancy, public registration, or a general multi-user role system. Consequential actions remain gated by explicit owner approval bound to the exact task and action. Credential rotation, revocation and secure remote access remain operational hardening requirements.

## Integration strategy

Adapters implement narrow interfaces. GitHub, model providers, databases and communication systems remain replaceable. Webhook handlers validate signatures, deduplicate delivery IDs and persist events before acknowledging them.

## Delivery stages

Build domain contracts and migrations first; then registry and memory; then execution and policy; then read-only project synchronization; finally bounded write operations and the private owner control plane.
