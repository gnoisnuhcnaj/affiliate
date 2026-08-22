#!/bin/bash
# Setup PostgreSQL backup cron job on openship VPS
# Run this AFTER deploying the app to openship
#
# NOTE: the cron job needs DATABASE_URL in its environment. Either hardcode an
# export line at the top of root's crontab or source an env file — a bare cron
# entry has no access to openship's runtime env vars.

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/affiliate-postgres}"

echo "Setting up daily PostgreSQL backup cron job..."

# Persistent backup directory (NOT /tmp — tmpfs is wiped on reboot)
sudo mkdir -p "$BACKUP_DIR"
sudo chmod 700 "$BACKUP_DIR"

# Make backup script executable (assumes running from repo root)
SCRIPT_PATH=$(readlink -f "$(dirname "$0")/backup-postgres.sh")
sudo chmod +x "$SCRIPT_PATH"

if ! command -v pg_dump >/dev/null 2>&1; then
  echo "WARN: pg_dump not found on this machine; install postgresql-client first" >&2
fi

# Replace any previous affiliate backup entry, keep other crontabs intact
EXISTING=$(crontab -l 2>/dev/null | grep -v "backup-postgres" || true)
{
  echo "$EXISTING"
  echo "0 17 * * * DATABASE_URL=\"\$DATABASE_URL\" /bin/bash $SCRIPT_PATH >> /var/log/affiliate-backup.log 2>&1"
} | crontab -

echo "✅ Cron job added!"
echo "📅 Backup runs daily at 17:00 UTC (= 00:00 WIB, right after the business day ends)"
echo "📁 Dumps: $BACKUP_DIR (7-day retention) + logs: /var/log/affiliate-backup.log"
echo ""
echo "IMPORTANT: cron does not inherit DATABASE_URL from openship. Export it in"
echo "the crontab (crontab -e) or source an env file inside the script."
echo ""
echo "To verify:"
echo "  crontab -l | grep backup-postgres"
echo ""
echo "To restore from backup:"
echo "  zcat $BACKUP_DIR/affiliate_postgres_*.sql.gz | psql [connection-string]"
