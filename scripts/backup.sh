#!/usr/bin/env bash
set -euo pipefail
umask 077

output="${1:-backups/company-agent-$(date -u +%Y%m%dT%H%M%SZ).dump}"
mkdir -p "$(dirname "$output")"
if [[ -e "$output" ]]; then
  echo "Refusing to overwrite existing backup: $output" >&2
  exit 1
fi

docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-acl' > "$output"
test -s "$output"
chmod 600 "$output"
echo "Backup created: $output"
