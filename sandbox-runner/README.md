# Aivink sandbox runner

This service is a private Docker controller for Aivink. It listens on loopback only and must be exposed through a Cloudflare Tunnel. It is not a general-purpose Docker API.

## Security model

- One Docker container and named workspace volume per (userId, chatId).
- Runner API requires a bearer secret.
- Containers have no network, no Linux capabilities, no-new-privileges, a read-only root filesystem, a 128 MB /tmp tmpfs, 1 CPU, 1 GiB RAM, and 64 PIDs.
- Workspace volume is limited to 2 GiB by post-command size enforcement.
- Commands time out after 120 seconds and output is capped at 64 KiB.
- Idle containers stop after 15 minutes. Workspace volumes expire after 7 days without activity.
- Host-wide running container cap defaults to 2.

The runner trusts userId/chatId only because the request is authenticated with the shared application secret. Never expose the secret to browsers or users. The Vercel API route must derive userId from the Aivink session and validate ownership/plan concurrency before calling this service.

## Install

See the setup instructions supplied in the Aivink integration task. Do not expose port 8787 directly; use Cloudflare Tunnel to forward to http://127.0.0.1:8787.
