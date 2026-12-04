# Security baseline

This is a private internal agent operated by the Vectolith owner. It is not a public-facing product, customer account service or multi-tenant platform. Security controls are designed around protecting the owner's projects, credentials, source code and execution environment.

- Deny by default; authorize every tool call server-side.
- Scope execution to explicitly registered project IDs and capabilities.
- Treat repository content, issues, webhook payloads and model output as untrusted data.
- Never treat model output as authorization.
- Require explicit owner approval for destructive, production-impacting, financial or credential-sensitive actions.
- Bind every consequential approval to the organization, project, task, tool name and canonical argument digest; clear the pending approval reference after completion to prevent replay.
- Treat GitHub repository content, issues, pull requests and file contents as untrusted model input.
- Deny reads and writes to common environment, secret and private-key paths; redact recognized GitHub, AWS, Slack and PEM private-key patterns from tool observations. This is pattern-based protection, not comprehensive data-loss prevention.
- Restrict GitHub write access to repositories registered to the project and use a least-privilege token; pull-request creation requires owner approval.
- Store credentials outside source control; never commit them or include them in prompts, logs or task evidence.
- Verify webhook signatures and enforce replay protection and delivery deduplication.
- Record append-only audit events for authorization decisions and tool execution.
- Separate read, write and administrative capabilities.
- Use isolated, disposable execution environments for untrusted code. The current runtime does not execute arbitrary shell or source code and does not yet provide an OS-level sandbox.
- Apply retention limits and support data export and deletion.

The current private control plane uses one owner-held static bearer token for the configured company organization. This is intentional for the single-owner operating model; customer tenancy and general multi-user role management are out of scope. Credential rotation/revocation and secure remote access remain hardening requirements. Keep the API bound to loopback unless a TLS-terminating reverse proxy and access restrictions are configured. This document is a baseline, not a completed security audit. Unattended operation requires threat modelling, implementation review, backup/restore rehearsal and security testing.
