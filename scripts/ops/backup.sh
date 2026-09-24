#!/bin/sh
# Respaldo diario de la base. Pensado para un cron del servidor:
#
#   0 3 * * *  DATABASE_URL=... BACKUP_DIR=/var/backups/renta /app/scripts/ops/backup.sh
#
# Formato custom de pg_dump (-Fc): comprimido y restaurable tabla por tabla con
# pg_restore. Conserva los ultimos KEEP_DAYS dias. Un respaldo que nunca se
# probo no es un respaldo: docs/DEPLOY.md explica como restaurarlo en una base de
# prueba una vez por mes.
set -eu
: "${DATABASE_URL:?Falta DATABASE_URL}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"

mkdir -p "$BACKUP_DIR"
FILE="$BACKUP_DIR/renta-$(date -u +%Y%m%d-%H%M%S).dump"
pg_dump --format=custom --no-owner --dbname="$DATABASE_URL" --file="$FILE"
echo "Respaldo: $FILE ($(du -h "$FILE" | cut -f1))"

find "$BACKUP_DIR" -name 'renta-*.dump' -mtime +"$KEEP_DAYS" -delete
