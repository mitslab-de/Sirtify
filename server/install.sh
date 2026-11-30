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
fi

if grep -Eq 'example-tailnet|you@example\.com' "$CONFIG_FILE"; then
  DETECTED=()
  if command -v tailscale >/dev/null 2>&1; then
    mapfile -t DETECTED < <(tailscale status --json 2>/dev/null | node -e '
      const fs = require("fs");
      const d = JSON.parse(fs.readFileSync(0, "utf8"));
      const self = d.Self || {};
      const user = (d.User || {})[String(self.UserID)] || {};
      process.stdout.write(String(self.DNSName || "").replace(/\.$/, "") + "\n" + String(user.LoginName || "") + "\n");
    ' 2>/dev/null) || true
  fi
  TS_HOST=${DETECTED[0]:-}
  TS_LOGIN=${DETECTED[1]:-}
  if [[ $TS_HOST =~ ^[A-Za-z0-9.-]+\.ts\.net$ && $TS_LOGIN =~ ^[A-Za-z0-9@._+-]+$ ]]; then
    CONFIG_TMP=$(mktemp)
    sed -e "s|sirtify-server\.example-tailnet\.ts\.net|$TS_HOST|" \
        -e "s|you@example\.com|$TS_LOGIN|" "$CONFIG_FILE" > "$CONFIG_TMP"
    install -o root -g sirtify -m 0640 "$CONFIG_TMP" "$CONFIG_FILE"
    unlink "$CONFIG_TMP"
    echo "Detected Tailscale host $TS_HOST and allowed login $TS_LOGIN."
  else
    systemctl daemon-reload
    echo "Could not detect the Tailscale hostname and login automatically." >&2
    echo "Set SIRTIFY_PUBLIC_HOST and SIRTIFY_ALLOWED_USERS in $CONFIG_FILE, then run this installer again." >&2
    exit 1
  fi
fi

chown -R root:root "$APP_DIR"
chmod -R u=rwX,go=rX "$APP_DIR"
systemctl daemon-reload
systemctl enable --now sirtify.service
systemctl restart sirtify.service
echo "Sirtify is installed. Next configure: sudo tailscale serve --bg http://127.0.0.1:8787"

