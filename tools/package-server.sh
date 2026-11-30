#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
VERSION=$(node -p "require('$ROOT_DIR/package.json').version")
ARCHIVE_ROOT="Sirtify-${VERSION}-linux-server"
OUTPUT_DIR="$ROOT_DIR/dist"

mkdir -p "$OUTPUT_DIR"
tar \
  --create \
  --gzip \
  --file "$OUTPUT_DIR/${ARCHIVE_ROOT}.tar.gz" \
  --directory "$ROOT_DIR" \
  --transform "s,^,${ARCHIVE_ROOT}/," \
  LICENSE README.md package.json server.js server public lib catalog

echo "Created $OUTPUT_DIR/${ARCHIVE_ROOT}.tar.gz"
