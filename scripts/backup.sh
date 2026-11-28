#!/bin/sh
# Bike[0] backups: database dump (pg_dump custom format) + photo uploads, with retention.
# Runs inside the `backup` compose service (postgres image, so pg_dump matches the server).
#   loop mode (default): back up now, then every BACKUP_INTERVAL_HOURS
#   once mode:           docker compose run --rm backup once
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
UPLOADS_DIR="${UPLOADS_DIR:-/data/uploads}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
INTERVAL_HOURS="${BACKUP_INTERVAL_HOURS:-24}"
: "${PGHOST:?PGHOST required}" "${PGUSER:?PGUSER required}" "${PGDATABASE:?PGDATABASE required}"

log() { echo "[backup] $(date -u +%Y-%m-%dT%H:%M:%SZ) $*"; }

backup_once() {
  mkdir -p "$BACKUP_DIR"
  stamp=$(date -u +%Y%m%d-%H%M%S)
  db_file="$BACKUP_DIR/bike0-db-$stamp.dump"
  tmp="$db_file.partial"

  pg_dump --format=custom --compress=6 --no-owner --file="$tmp"
  pg_restore --list "$tmp" > /dev/null          # verify the dump is readable before keeping it
  mv "$tmp" "$db_file"
  log "database → $(basename "$db_file") ($(du -h "$db_file" | cut -f1))"

  if [ -d "$UPLOADS_DIR" ] && [ -n "$(ls -A "$UPLOADS_DIR" 2>/dev/null)" ]; then
    up_file="$BACKUP_DIR/bike0-uploads-$stamp.tar.gz"
    tar -czf "$up_file.partial" -C "$UPLOADS_DIR" . && mv "$up_file.partial" "$up_file"
    log "photos   → $(basename "$up_file") ($(du -h "$up_file" | cut -f1))"
  else
    log "photos   → none to back up (empty or using S3 storage)"
  fi

  find "$BACKUP_DIR" -maxdepth 1 -name 'bike0-*' -type f -mtime +"$KEEP_DAYS" -print -exec rm -f {} \; | sed 's/^/[backup] pruned /'
  date -u +%s > "$BACKUP_DIR/.last-success"
}

case "${1:-loop}" in
  once) backup_once ;;
  loop)
    log "every ${INTERVAL_HOURS}h, keeping ${KEEP_DAYS} days, into $BACKUP_DIR"
    while true; do
      backup_once || log "FAILED — will retry next cycle"
      sleep $((INTERVAL_HOURS * 3600))
    done ;;
  *) echo "usage: backup.sh [loop|once]"; exit 2 ;;
esac
