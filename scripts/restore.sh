#!/usr/bin/env bash
set -euo pipefail

backup="${1:?Usage: scripts/restore.sh path/to/backup.dump}"
if [[ ! -s "$backup" ]]; then
  echo "Backup file is missing or empty: $backup" >&2
  exit 1
fi
if [[ "${CONFIRM_RESTORE:-}" != "YES" ]]; then
  echo "Restore replaces database objects. Set CONFIRM_RESTORE=YES after verifying the target database." >&2
  exit 1
fi

docker compose exec -T postgres sh -c 'pg_restore --clean --if-exists --no-owner --no-acl --exit-on-error -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$backup"
echo "Restore completed from: $backup"
