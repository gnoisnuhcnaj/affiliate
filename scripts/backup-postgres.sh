#!/bin/bash
# Production PostgreSQL Backup Script for Affiliate LivouGroup
# Runs via cron job: 0 2 * * * /path/to/backup-postgres.sh
#
# Keeps a rotating window of compressed dumps in a PERSISTENT directory and,
# when the AWS CLI is configured, mirrors them to S3-compatible object storage.
# The previous version deleted its own dump right after creating it — a backup
# that stores nothing is worse than no backup script at all.

set -euo pipefail

# Configuration (override via env when needed)
BACKUP_DIR="${BACKUP_DIR:-/var/backups/affiliate-postgres}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
S3_BACKUP_BUCKET="${S3_BACKUP_BUCKET:-}"   # e.g. s3://affiliate-backups — empty = local only
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_FILENAME="affiliate_postgres_${TIMESTAMP}.sql.gz"
BACKUP_PATH="${BACKUP_DIR}/${BACKUP_FILENAME}"

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL not set." >&2
  exit 1
fi

# Parse DATABASE_URL (postgresql://user:pass@host:port/db?params)
PG_HOST=$(echo "$DATABASE_URL" | sed -E 's|^[^@]+@([^:/?]+).*|\1|')
PG_PORT=$(echo "$DATABASE_URL" | sed -E 's|^[^@]+@[^:/]+:([0-9]+).*|\1|')
PG_PORT=${PG_PORT:-5432}
PG_DATABASE=$(echo "$DATABASE_URL" | sed -E 's|/([^/?]+)(\?.*)?$|\1|')
PG_USER=$(echo "$DATABASE_URL" | sed -E 's|^postgresql://([^:@]+):.*|\1|')
PG_PASSWORD=$(echo "$DATABASE_URL" | sed -E 's|^[^:]+://[^:]+:([^@]*)@.*|\1|')

mkdir -p "$BACKUP_DIR"

echo "Starting backup at $(date)"
echo "Database: $PG_DATABASE on $PG_HOST:$PG_PORT"

export PGPASSWORD="$PG_PASSWORD"
pg_dump -h "$PG_HOST" -p "$PG_PORT" -U "$PG_USER" -d "$PG_DATABASE" \
  --no-owner --no-privileges | gzip > "$BACKUP_PATH"
unset PGPASSWORD

# Fail hard on an empty dump — pg_dump failures must not look like backups.
if [[ ! -s "$BACKUP_PATH" ]]; then
  echo "ERROR: Backup file missing or empty: $BACKUP_PATH" >&2
  exit 1
fi

BACKUP_SIZE=$(du -h "$BACKUP_PATH" | cut -f1)
echo "Backup created: $BACKUP_PATH ($BACKUP_SIZE)"

# Mirror to object storage when a bucket is configured
if [[ -n "$S3_BACKUP_BUCKET" ]]; then
  if command -v aws >/dev/null 2>&1; then
    aws s3 cp "$BACKUP_PATH" "$S3_BACKUP_BUCKET/$BACKUP_FILENAME"
    echo "Uploaded to $S3_BACKUP_BUCKET/$BACKUP_FILENAME"
  else
    echo "WARN: aws CLI not found; dump kept locally only" >&2
  fi
fi

# Rotate old LOCAL backups beyond the retention window
find "$BACKUP_DIR" -name "*.sql.gz" -type f -mtime +"$RETENTION_DAYS" -delete
echo "Rotation done: dumps older than ${RETENTION_DAYS} days removed"

echo "Backup completed successfully at $(date)"
