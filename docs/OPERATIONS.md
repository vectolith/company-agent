# Operations runbook

## Deployment boundary

The Compose deployment is a self-hosted baseline, not a managed high-availability topology. It binds the API to loopback on the host. Do not publish port 3000 directly to the internet. Remote access requires a TLS-terminating reverse proxy, network restrictions and operational monitoring.

## First deployment

1. Create a private .env from .env.example.
2. Set a unique POSTGRES_PASSWORD and a cryptographically random CONTROL_PLANE_TOKEN of at least 32 characters.
3. Start only the database with docker compose up -d postgres.
4. Load the environment into your shell with set -a; source .env; set +a.
5. Run npm run migrate from the host using DATABASE_URL.
6. Run ORGANIZATION_NAME="Vectolith" npm run bootstrap and copy the printed UUID into COMPANY_ORGANIZATION_ID in .env.
7. Start Ollama with `docker compose up -d ollama`.
8. Pull the selected local model with `docker compose exec ollama ollama pull "$AGENT_MODEL"`. Model selection, memory requirements and quality are deployment decisions; no model is pulled automatically.
9. Run `docker compose up --build -d` to start the API and separate worker.
10. Confirm GET http://127.0.0.1:3000/health returns HTTP 200.
11. Verify that the GitHub token, if configured, has only read access to the intended repositories.

## Backups

Create a PostgreSQL custom-format backup with:

    bash scripts/backup.sh

The script creates a private backup file under backups/ and refuses to overwrite an existing file. Copy backups to a separate encrypted storage location. A backup stored only on the same host is not disaster recovery.

Restore only after verifying the target environment and backup:

    CONFIRM_RESTORE=YES bash scripts/restore.sh backups/company-agent-YYYYMMDDTHHMMSSZ.dump

A restore replaces database objects. Perform a restore rehearsal in an isolated environment before relying on a backup. Back up the Ollama volume separately if model cache preservation is required.

## Upgrades

- Review migrations before deploying a new image.
- Take and verify a backup before schema changes.
- Deploy one application instance during migrations; the migration runner uses a PostgreSQL advisory lock.
- Confirm migration completion, health status and CI evidence before routing traffic.
- Migrations are forward-applied. No automatic downgrade is provided; recovery from a bad migration is restore-and-redeploy or a reviewed forward-fix.

## Credentials

- Never commit .env, database dumps or model caches.
- Rotate the control-plane token by changing the secret and restarting the service; clients using the old token will be denied.
- Use a dedicated least-privilege GitHub token limited to repository contents and pull-request permissions for registered repositories. The PR write tool is registered only when this token is configured and every PR action requires exact task-bound operator approval.
- Set DATABASE_SSL=true when connecting to a PostgreSQL endpoint with a certificate chain trusted by the runtime.
- Do not pass credentials in task prompts, memory records, model context or audit details.

## Monitoring and recovery

- Monitor /health and container restart counts.
- Alert on repeated worker lease recovery, failed tasks, database connection errors and disk pressure.
- Keep PostgreSQL storage, backup storage and Ollama model storage on persistent volumes.
- Test host reboot recovery, database restore, model re-pull and credential rotation.
- The API stores company-wide memory at `POST /v1/memory` and lists it at `GET /v1/memory`; project memory uses `POST /v1/projects/{projectId}/memory` and `GET /v1/projects/{projectId}/memory`. The API registers projects at `POST /v1/projects` with a project `name` and optional `description` and `repositoryUrls`, accepts tasks at `POST /v1/projects/{projectId}/tasks`, lists tasks at `GET /v1/projects/{projectId}/tasks`, returns execution output/error/attempt details at `GET /v1/projects/{projectId}/tasks/{taskId}`, and exposes pending approvals at `GET /v1/projects/{projectId}/approvals`. Approval decisions use `POST /v1/projects/{projectId}/approvals/{approvalId}` with `{"decision":"approved"}` or `{"decision":"rejected"}`. The worker executes registered low-risk tools and pauses elevated-risk actions for an exact task-bound approval. Cancel queued or approval-waiting tasks with `POST /v1/projects/{projectId}/tasks/{taskId}/cancel`; the endpoint uses an optimistic state transition and records an operator audit event. It deliberately returns HTTP 409 for running tasks because active-tool cancellation propagation is not yet implemented; a database status change must not be mistaken for stopping an in-flight side effect. After approval it resumes the saved proposal, not a newly generated one. GitHub reads and pull-request creation are project-scoped. The write tool is available only when `GITHUB_TOKEN` is configured; it requires an operator approval tied to the exact proposed action. Do not treat task submission as proof of successful execution.

## Release gate

Production release still requires a threat-model review, TLS proxy configuration, tested backup restoration, secret rotation rehearsal, load/concurrency tests, worker orchestration and end-to-end acceptance of the complete task lifecycle.


## Owner dashboard and CLI

The API serves the owner dashboard at `/` and `/dashboard`. Enter the control-plane URL and owner bearer token in the connection dialog. The token is held in browser session storage only. The dashboard uses same-origin API requests and should remain on loopback or behind the trusted TLS proxy described above. Do not embed the owner token into HTML, environment-generated frontend bundles or source control.

The terminal client is available through `npm run agent -- <command>`. Set `COMPANY_AGENT_URL` (default `http://127.0.0.1:3000`) and `CONTROL_PLANE_TOKEN`. Run `npm run agent -- help` for command syntax. Dashboard and CLI are API clients; neither bypasses task state transitions, project scoping or approval gates.
