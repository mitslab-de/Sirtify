#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR=${1:-/var/backups/sirtify}
SOURCE_DIR=/var/lib/sirtify
STAMP=$(date -u +%Y-%m-%dT%H%M%SZ)

if [[ ${EUID} -ne 0 ]]; then
  echo "Run this backup with sudo." >&2
  exit 1
fi
if [[ ! -d "$SOURCE_DIR" ]]; then
  echo "$SOURCE_DIR does not exist." >&2
  exit 1
fi

install -d -o root -g root -m 0700 "$BACKUP_DIR"
tar --create --gzip --file "$BACKUP_DIR/sirtify-$STAMP.tar.gz" --directory "$SOURCE_DIR" .
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'sirtify-*.tar.gz' -mtime +30 -delete
echo "$BACKUP_DIR/sirtify-$STAMP.tar.gz"

