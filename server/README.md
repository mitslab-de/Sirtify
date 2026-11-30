# Sirtify on Ubuntu Server

This deployment keeps Sirtify private: Node listens only on `127.0.0.1`, while Tailscale Serve provides the HTTPS endpoint and authenticated user identity. Do not expose port 8787 through a router, cloud firewall, reverse proxy, Tailscale Funnel, or DynDNS.

## Security model

- Tailscale encrypts transport and restricts which users can reach the server.
- Tailscale Serve terminates HTTPS and passes the authenticated login in a protected identity header.
- Sirtify accepts only its configured hostname and explicit login allowlist.
- State-changing browser requests require a same-origin HTTPS `Origin` header.
- The systemd service has no Linux capabilities and can write only `/var/lib/sirtify`.

Processes already running as root on the Ubuntu server remain trusted. Keep the OS patched and do not install unrelated services on the same host.

## 1. Prepare Ubuntu and Tailscale

Install current security updates, Node.js 18 or newer, Git, and Tailscale. Before authenticating the server, open **Access controls** in the Tailscale admin console and merge the contents of `tailscale-policy.example.hujson` into your existing policy. Replace every `you@example.com` with your exact Tailscale login. Do not overwrite unrelated existing policy sections.

The `tagOwners` entry must be saved before the server can request `tag:sirtify`. Then authenticate the Ubuntu server as the tagged, non-user device:

```bash
sudo tailscale login --advertise-tags=tag:sirtify
tailscale status
```

Open the login URL printed by the first command. If Tailscale reports that the tag is invalid or not permitted, the policy was not saved yet, the login does not match its `tagOwners` entry, or your account lacks permission to assign the tag. Do not bypass this by exposing the application publicly.

If UFW is enabled, there is no need to allow port 8787. SSH should preferably be allowed only through Tailscale; verify a second SSH session before changing existing firewall access.

## 2. Install Sirtify

From a trusted checkout of this repository:

```bash
sudo ./server/install.sh
sudoedit /etc/sirtify/sirtify.env
sudo ./server/install.sh
```

Set:

- `SIRTIFY_PUBLIC_HOST` to the exact `*.ts.net` hostname, without `https://` or a path.
- `SIRTIFY_ALLOWED_USERS` to one or more comma-separated Tailscale logins.

The installer deliberately refuses to start while example values remain.

## 3. Publish inside the tailnet

```bash
sudo tailscale serve --bg http://127.0.0.1:8787
tailscale serve status
```

Open the HTTPS URL printed by `tailscale serve status`. The hostname must match `SIRTIFY_PUBLIC_HOST`. Serve is private to the tailnet; do **not** enable Funnel.

Useful checks:

```bash
systemctl status sirtify
journalctl -u sirtify -n 100 --no-pager
curl --fail http://127.0.0.1:8787/api/ping
ss -ltnp | grep 8787
```

The final command must show `127.0.0.1:8787`, never `0.0.0.0:8787` or `[::]:8787`.

## Updates

Review and check out the desired release or commit, then rerun:

```bash
sudo ./server/install.sh
```

The installer replaces application files but does not touch `/var/lib/sirtify`. Pinning a reviewed tag or commit is safer than unattended updates from a moving branch.

## Backups

Sirtify retains its normal in-app daily database backups. These are not sufficient if the server disk fails. Create an external archive with:

```bash
sudo ./server/backup.sh /mnt/encrypted-backup/sirtify
```

The script retains archives for 30 days. Store its destination on encrypted storage or copy it to an encrypted off-site backup. Test restoration periodically on a separate machine.

To restore, stop the service, archive the current data directory, extract the chosen archive into `/var/lib/sirtify`, restore ownership to `sirtify:sirtify`, and start the service again. Never overwrite the only copy of the current data while testing a restore.

## Removing network publication

```bash
sudo tailscale serve --https=443 off
sudo systemctl disable --now sirtify
```

Application data remains in `/var/lib/sirtify` until deliberately removed.

