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

version_at_least() {
  printf '%s\n%s\n' "$2" "$1" | sort -V -C
}

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 18 or newer is required." >&2
  exit 1
fi
NODE_MAJOR=$(node -p "Number(process.versions.node.split('.')[0])")
if (( NODE_MAJOR < 18 )); then
  echo "Node.js 18 or newer is required; found $(node --version)." >&2
  exit 1
fi

if ! command -v tailscale >/dev/null 2>&1; then
  echo "Tailscale is required. Install it from https://tailscale.com/download/linux and connect this server first." >&2
  exit 1
fi
TAILSCALE_VERSION=$(tailscale version 2>/dev/null | head -n 1)
TAILSCALE_VERSION=${TAILSCALE_VERSION#v}
TAILSCALE_VERSION=${TAILSCALE_VERSION%%-*}
if [[ -z $TAILSCALE_VERSION ]] || ! version_at_least "$TAILSCALE_VERSION" 1.98.9; then
  echo "Tailscale 1.98.9 or newer is required; found ${TAILSCALE_VERSION:-unknown}. Update Tailscale, then run this installer again." >&2
  exit 1
fi
if ! tailscale status >/dev/null 2>&1; then
  echo "This server is not connected to Tailscale. Connect it first, then run this installer again." >&2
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
  mapfile -t DETECTED < <(tailscale status --json 2>/dev/null | node -e '
      const fs = require("fs");
      const d = JSON.parse(fs.readFileSync(0, "utf8"));
      const self = d.Self || {};
      const user = (d.User || {})[String(self.UserID)] || {};
      process.stdout.write(String(self.DNSName || "").replace(/\.$/, "") + "\n" + String(user.LoginName || "") + "\n");
    ' 2>/dev/null) || true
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
echo "Sirtify is installed. Publish it privately with:"
echo "  sudo tailscale serve --bg unix:/run/sirtify/sirtify.sock"
echo "Then show the private HTTPS address with: tailscale serve status"

