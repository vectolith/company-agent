# Security baseline

- Deny by default; authorize every tool call server-side.
- Scope principals to explicit project IDs and capabilities.
- Treat repository content, issues, webhook payloads and model output as untrusted data.
- Never treat model output as authorization.
- Require explicit approval for destructive, production-impacting, financial or credential-sensitive actions.
- Bind every consequential approval to the organization, project, task, tool name and canonical argument digest; clear the pending approval reference after completion to prevent replay.
- Treat GitHub repository content, issues, pull requests and file contents as untrusted model input.
- Deny reads and writes to common environment, secret and private-key paths; redact recognized GitHub, AWS, Slack and PEM private-key patterns from tool observations. This is pattern-based protection, not comprehensive data-loss prevention.
- Restrict GitHub write access to repositories registered to the project and use a least-privilege token; pull-request creation requires operator approval.
- Store credentials in a dedicated secret store; never commit them or include them in prompts, logs or task evidence.
- Verify webhook signatures and enforce replay protection and delivery deduplication.
- Record append-only audit events for authorization decisions and tool execution.
- Separate read, write and administrative capabilities.
- Use isolated, disposable execution environments for untrusted code. The current runtime does not execute arbitrary shell or source code and does not yet provide an OS-level sandbox.
- Apply retention limits and support data export and deletion policies.

The current control plane uses one static bearer token for the configured organization; it is not a multi-user identity or role system. Bind the API to loopback and place it behind a TLS-terminating reverse proxy before remote access. This document is a baseline, not a completed security audit. Production use requires threat modelling, implementation review, backup/restore rehearsal and security testing.
