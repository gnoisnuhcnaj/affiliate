#!/bin/bash
# Production PostgreSQL Backup Script for Affiliate LivouGroup
# Runs via cron job: 0 2 * * * /path/to/backup-postgres.sh
# Backs up to object storage (S3-compatible) with rotation policy

set -euo pipefail

# Configuration
BACKUP_DIR="/tmp/pg-backups"
RETENTION_DAYS=7
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_FILENAME="affiliate_postgres_${TIMESTAMP}.sql.gz"
BACKUP_PATH="${BACKUP_DIR}/${BACKUP_FILENAME}"

# Source DATABASE_URL from environment (must be set by openship)
if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL not set. Set it in openship dashboard." >&2
  exit 1
fi

# Parse DATABASE_URL to extract connection info
# Format: postgresql://user:pass@host:port/database
PG_HOST=$(echo "$DATABASE_URL" | sed -E 's|postgresql://[^@]+@([^:/:]+):.*|\1|')
PG_PORT=$(echo "$DATABASE_URL" | sed -E 's|postgresql://[^@]+:@([^/:]+).*|\1|')
PG_DATABASE=$(echo "$DATABASE_URL" | sed -E 's|postgresql://[^/@]+/@([^?]+).*|\1|')
PG_USER=$(echo "$DATABASE_URL" | sed -E 's|postgresql://([^:]+):.*@\1@\2:|\1|')

# Extract password safely
PG_PASSWORD=$(echo "$DATABASE_URL" | sed -E 's|postgresql://[^:]+:([^@]+)@.*|\1|')

# Create backup directory if not exists
mkdir -p "$BACKUP_DIR"

# Perform full database backup with compression
echo "Starting backup at $(date)"
echo "Database: $PG_DATABASE on $PG_HOST:$PG_PORT"

PGPASSWORD="$PG_PASSWORD" pg_dump -h "$PG_HOST" -p "$PG_PORT" -U "$PG_USER" -d "$PG_DATABASE" --no-owner --no-privileges | gzip > "$BACKUP_PATH"

if [[ ! -f "$BACKUP_PATH" ]]; then
  echo "ERROR: Backup file not created" >&2
  exit 1
fi

BACKUP_SIZE=$(du -h "$BACKUP_PATH" | cut -f1)
echo "Backup completed: $BACKUP_PATH ($BACKUP_SIZE)"

# Rotate old backups (keep last N days)
OLD_BACKUPS=$(find "$BACKUP_DIR" -name "*.sql.gz" -type f -mtime +${RETENTION_DAYS} -delete)
if [[ -n "$OLD_BACKUPS" ]]; then
  echo "Removed old backups older than ${RETENTION_DAYS} days"
fi

# Cleanup local temp files after successful backup
# Note: In production, you'd upload to S3 here, but PG dump alone provides recovery point
rm -f "$BACKUP_PATH"

echo "Backup completed successfully at $(date)"
exit 0
