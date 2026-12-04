# Architecture

## System boundary

The company agent is a standalone platform. Product repositories remain authoritative for their own source code, issues and release state. The agent stores references, observations, decisions and task evidence; it must not silently replace source-of-truth records.

## Context model

1. Company context: organization-wide strategy, standards and cross-project relationships.
2. Project context: project-specific architecture, repository state, decisions and work.
3. Task context: bounded inputs, authorized tools, outputs and evidence.

Context assembly must apply authorization before retrieval. Shared memory does not imply shared execution permissions.

## Execution lifecycle

Tasks are durable state machines. A task is queued, running, optionally paused for approval, then succeeded, failed or cancelled. Failed tasks may be explicitly re-queued. Terminal success and cancellation are immutable.

Every tool call should record its actor, project scope, capability, input reference, result reference, timestamps and outcome. Secrets must be redacted before persistence.

## Integration strategy

Adapters implement narrow interfaces. GitHub, model providers, databases and communication systems remain replaceable. Webhook handlers validate signatures, deduplicate delivery IDs and persist events before acknowledging them.

## Delivery stages

Build domain contracts and migrations first; then registry and memory; then execution and policy; then read-only GitHub synchronization; finally bounded write operations and the control-plane API.
