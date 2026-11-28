#!/usr/bin/env bash
# Restore a Bike[0] backup into the running compose stack.
#   scripts/restore.sh backups/bike0-db-20261128-020000.dump [backups/bike0-uploads-20261128-020000.tar.gz]
# The API is stopped during the restore and started again afterwards. Existing data is REPLACED.
set -euo pipefail

db_dump="${1:?usage: scripts/restore.sh <db.dump> [uploads.tar.gz]}"
uploads="${2:-}"
[ -f "$db_dump" ] || { echo "No such file: $db_dump"; exit 1; }
[ -z "$uploads" ] || [ -f "$uploads" ] || { echo "No such file: $uploads"; exit 1; }

read -r -p "This REPLACES the current database${uploads:+ and photos}. Type 'restore' to continue: " answer
[ "$answer" = "restore" ] || { echo "Aborted."; exit 1; }

docker compose stop api
docker compose exec -T db pg_restore --clean --if-exists --no-owner -U bike0 -d bike0 < "$db_dump"
if [ -n "$uploads" ]; then
  docker compose run --rm --no-deps -T --entrypoint sh -v "$(cd "$(dirname "$uploads")" && pwd)/$(basename "$uploads"):/restore.tar.gz:ro" \
    backup -c 'find /data/uploads -mindepth 1 -delete && tar -xzf /restore.tar.gz -C /data/uploads'
fi
docker compose start api
echo "Restored. The API re-runs migrations on start; check: docker compose logs -f api"
