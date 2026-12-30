#!/usr/bin/env bash
set -Eeuo pipefail

REPO_RAW="https://raw.githubusercontent.com/zhaliejx/chat-aivink/main/sandbox-runner"
INSTALL_DIR="/opt/aivink-sandbox-runner"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run this installer as root." >&2
  exit 1
fi
command -v docker >/dev/null || { echo "Docker is required and was not found."; exit 1; }
command -v curl >/dev/null || { echo "curl is required."; exit 1; }
if ! command -v node >/dev/null; then
  echo "Node.js is missing; installing the Ubuntu package..."
  apt-get update
  apt-get install -y nodejs
fi
command -v openssl >/dev/null || { echo "openssl is required."; exit 1; }
node -e 'if (Number(process.versions.node.split(".")[0]) < 18) process.exit(1)' || { echo "Node.js 18 or newer is required."; exit 1; }

echo "[1/6] Preparing runner files..."
install -d -m 0755 "$INSTALL_DIR"
curl -fsSL "$REPO_RAW/server.mjs" -o "$INSTALL_DIR/server.mjs"
curl -fsSL "$REPO_RAW/Dockerfile.sandbox" -o "$INSTALL_DIR/Dockerfile.sandbox"
curl -fsSL "$REPO_RAW/aivink-sandbox-runner.service" -o /etc/systemd/system/aivink-sandbox-runner.service
curl -fsSL "$REPO_RAW/cloudflared-quick-tunnel.service" -o /etc/systemd/system/cloudflared-quick-tunnel.service

echo "[2/6] Building the sandbox image..."
docker build --pull -f "$INSTALL_DIR/Dockerfile.sandbox" -t aivink-sandbox:1 "$INSTALL_DIR"

echo "[3/6] Creating private runner credentials..."
if [[ ! -s /etc/aivink-sandbox-runner.env ]]; then
  SECRET="$(openssl rand -hex 32)"
  umask 077
  printf 'SANDBOX_RUNNER_SECRET=%s\nSANDBOX_MAX_RUNNING=2\nPORT=8787\n' "$SECRET" > /etc/aivink-sandbox-runner.env
else
  SECRET="$(sed -n 's/^SANDBOX_RUNNER_SECRET=//p' /etc/aivink-sandbox-runner.env | head -n1)"
  if [[ "${#SECRET}" -lt 48 ]]; then
    echo "Existing runner secret is invalid; refusing to overwrite it." >&2
    exit 1
  fi
fi
chmod 0600 /etc/aivink-sandbox-runner.env
install -d -m 0700 /var/lib/aivink-runner

echo "[4/6] Installing Cloudflare cloudflared..."
if ! command -v cloudflared >/dev/null; then
  ARCH="$(dpkg --print-architecture)"
  case "$ARCH" in
    amd64) PACKAGE="cloudflared-linux-amd64.deb" ;;
    arm64) PACKAGE="cloudflared-linux-arm64.deb" ;;
    *) echo "Unsupported Debian architecture: $ARCH" >&2; exit 1 ;;
  esac
  curl -fL "https://github.com/cloudflare/cloudflared/releases/latest/download/$PACKAGE" -o /tmp/cloudflared.deb
  dpkg -i /tmp/cloudflared.deb
  rm -f /tmp/cloudflared.deb
fi

echo "[5/6] Enabling services..."
systemctl daemon-reload
systemctl enable --now aivink-sandbox-runner.service
sleep 2
curl -fsS http://127.0.0.1:8787/health >/dev/null
systemctl enable --now cloudflared-quick-tunnel.service
sleep 5

echo "[6/6] Installation summary"
echo "=== RUNNER HEALTH ==="
curl -fsS http://127.0.0.1:8787/health
echo
echo "=== QUICK TUNNEL URL ==="
journalctl -u cloudflared-quick-tunnel.service -n 80 --no-pager | grep -Eo 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' | tail -n 1 || true
echo
echo "=== VERCEL SECRET (copy to SANDBOX_RUNNER_SECRET) ==="
echo "$SECRET"
echo
echo "Set SANDBOX_RUNNER_URL to the Quick Tunnel URL above and SANDBOX_RUNNER_SECRET to the secret above in the Vercel Production environment."
echo "Do not share the secret in chat, screenshots, or logs."
