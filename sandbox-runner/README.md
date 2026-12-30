# Aivink sandbox runner

This service is a private Docker controller for Aivink. It listens on loopback only and is exposed through a Cloudflare Quick Tunnel. It is not a general-purpose Docker API.

## Install on the VPS

Run as root:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/zhaliejx/chat-aivink/main/sandbox-runner/install.sh)
```

Requirements: Docker, Node.js 18+, curl, openssl, systemd, and root access.

The installer builds the fixed sandbox image, creates a random 256-bit bearer secret in `/etc/aivink-sandbox-runner.env`, installs cloudflared, and enables both systemd services. It prints the temporary Quick Tunnel URL and the secret once at the end.

## Security model

- One Docker container and named workspace volume per (userId, chatId).
- Runner API requires a bearer secret.
- Containers have no network, no Linux capabilities, no-new-privileges, a read-only root filesystem, a 128 MB /tmp tmpfs, 1 CPU, 1 GiB RAM, and 64 PIDs.
- Workspace volume is limited to 2 GiB by post-command size enforcement.
- Commands time out after 120 seconds and output is capped at 64 KiB.
- Idle containers stop after 15 minutes. Workspace volumes expire after 7 days without activity.
- Host-wide running container cap defaults to 2.
- API listens only on 127.0.0.1:8787. Cloudflare provides the HTTPS transport.

A Quick Tunnel URL is temporary and may change after a tunnel restart. If it changes, update `SANDBOX_RUNNER_URL` in Vercel Production and redeploy. Never expose port 8787 directly.
