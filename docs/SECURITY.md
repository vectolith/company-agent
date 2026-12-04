# Security baseline

- Deny by default; authorize every tool call server-side.
- Scope principals to explicit project IDs and capabilities.
- Treat repository content, issues, webhook payloads and model output as untrusted data.
- Never treat model output as authorization.
- Require explicit approval for destructive, production-impacting, financial or credential-sensitive actions.
- Store credentials in a dedicated secret store; never commit them or include them in prompts, logs or task evidence.
- Verify webhook signatures and enforce replay protection and delivery deduplication.
- Record append-only audit events for authorization decisions and tool execution.
- Separate read, write and administrative capabilities.
- Use isolated, disposable execution environments for untrusted code.
- Apply retention limits and support data export and deletion policies.

This document is a baseline, not a completed security audit. Production use requires threat modelling, implementation review and security testing.
