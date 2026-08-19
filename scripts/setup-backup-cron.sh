#!/bin/bash
# Setup PostgreSQL backup cron job on openship VPS
# Run this AFTER deploying the app to openship

echo "Setting up daily PostgreSQL backup cron job..."

# Create backup directory in root (/tmp for simplicity)
sudo mkdir -p /tmp/pg-backups
sudo chmod 755 /tmp/pg-backups

# Make backup script executable (assumes running from repo root)
SCRIPT_PATH=$(readlink -f "$(dirname "$0")/backup-postgres.sh")
sudo chmod +x "$SCRIPT_PATH"

# Add cron job (runs daily at 2 AM UTC)
(crontab -l 2>/dev/null | grep -v "backup-postgres" || true) | sudo crontab -
echo "0 2 * * * /bin/bash $SCRIPT_PATH >> /var/log/affiliate-backup.log 2>&1" | sudo crontab -

echo "✅ Cron job added!"
echo "📅 Backup runs daily at 2 AM UTC"
echo "📁 Logs are saved to /var/log/affiliate-backup.log"
echo "🗑️ Old backups are automatically removed after 7 days"
echo ""
echo "To verify:"
echo "  crontab -l | grep backup-postgres"
echo ""
echo "To restore from backup:"
echo "  zcat /tmp/pg-backups/affiliate_postgres_*.sql.gz | psql [connection-string]"