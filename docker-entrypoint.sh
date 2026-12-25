#!/bin/sh
# Runs before the API on every container start. Each step is idempotent.
set -e
cd /app
TSX=node_modules/.bin/tsx

echo "[bike0] migrating database"
$TSX src/db/migrate.ts

case "${SEED_ON_START:-if-empty}" in
  if-empty) $TSX src/seed/run.ts --if-empty ;;
  always)   echo "[bike0] SEED_ON_START=always: re-applying seed specs (overwrites edits to seed parts)"; $TSX src/seed/run.ts ;;
  false|no|0) echo "[bike0] seeding disabled" ;;
  *) echo "[bike0] unknown SEED_ON_START='${SEED_ON_START}' (use if-empty | always | false)"; exit 1 ;;
esac

if [ "${DEMO_DATA:-false}" = "true" ]; then
  # The shop works without demo data, so a problem here must not keep the API from starting.
  $TSX src/seed/demo.ts --if-empty || echo "[bike0] demo data was not loaded completely (reason above); starting anyway"
fi

echo "[bike0] starting API on port ${PORT:-3000}"
exec "$@"
