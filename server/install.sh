#!/usr/bin/env bash
set -euo pipefail

if [[ ${EUID} -ne 0 ]]; then
  echo "Run this installer with sudo." >&2
  exit 1
fi

SOURCE_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
APP_DIR=/opt/sirtify
CONFIG_DIR=/etc/sirtify
DATA_DIR=/var/lib/sirtify

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 18 or newer is required." >&2
  exit 1
fi
NODE_MAJOR=$(node -p "Number(process.versions.node.split('.')[0])")
if (( NODE_MAJOR < 18 )); then
  echo "Node.js 18 or newer is required; found $(node --version)." >&2
  exit 1
fi

if ! getent passwd sirtify >/dev/null; then
  useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin sirtify
fi

install -d -o root -g root -m 0755 "$APP_DIR" "$CONFIG_DIR"
install -d -o sirtify -g sirtify -m 0700 "$DATA_DIR"

# Install only runtime files. Existing user data lives separately in /var/lib/sirtify.
rm -rf "$APP_DIR/public" "$APP_DIR/lib" "$APP_DIR/catalog"
cp -a "$SOURCE_DIR/public" "$SOURCE_DIR/lib" "$APP_DIR/"
if [[ -d "$SOURCE_DIR/catalog" ]]; then cp -a "$SOURCE_DIR/catalog" "$APP_DIR/"; fi
install -o root -g root -m 0644 "$SOURCE_DIR/server.js" "$SOURCE_DIR/package.json" "$APP_DIR/"
install -o root -g root -m 0644 "$SOURCE_DIR/server/sirtify.service" /etc/systemd/system/sirtify.service

CONFIG_FILE="$CONFIG_DIR/sirtify.env"
if [[ ! -e "$CONFIG_FILE" ]]; then
  install -o root -g sirtify -m 0640 "$SOURCE_DIR/server/sirtify.env.example" "$CONFIG_FILE"
  systemctl daemon-reload
  echo "Created $CONFIG_FILE. Replace both example values, then run this installer again."
  exit 0
fi

if grep -Eq 'example-tailnet|you@example\.com' "$CONFIG_FILE"; then
  echo "Refusing to start with placeholders in $CONFIG_FILE." >&2
  echo "Set SIRTIFY_PUBLIC_HOST and SIRTIFY_ALLOWED_USERS, then run this installer again." >&2
  exit 1
fi

chown -R root:root "$APP_DIR"
chmod -R u=rwX,go=rX "$APP_DIR"
systemctl daemon-reload
systemctl enable --now sirtify.service
systemctl restart sirtify.service
echo "Sirtify is installed. Next configure: sudo tailscale serve --bg http://127.0.0.1:8787"

