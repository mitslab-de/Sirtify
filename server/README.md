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

Install current security updates, Node.js 18 or newer, Git, and Tailscale. If this server was already connected to your tailnet, only verify the connection:

```bash
tailscale status
```

If the command lists your server and other devices, Tailscale is ready. Do **not** run `tailscale up`, re-authenticate the machine, or configure `tag:sirtify`; none of those actions are required to install Sirtify.

The supplied `tailscale-policy.example.hujson` is optional advanced hardening for administrators who deliberately manage servers as tagged non-user devices. A normal existing Tailscale connection works without it.

If UFW is enabled, there is no need to allow port 8787. SSH should preferably be allowed only through Tailscale; verify a second SSH session before changing existing firewall access.

## 2. Install Sirtify

From a trusted checkout of this repository:

```bash
sudo ./server/install.sh
```

The installer automatically reads the following values from the existing Tailscale connection:

- the server's exact `*.ts.net` hostname;
- the Tailscale login allowed to open Sirtify.

If automatic detection is not possible, the installer stops safely and asks you to edit `/etc/sirtify/sirtify.env`. Set `SIRTIFY_PUBLIC_HOST` to the exact hostname without `https://` or a path, set `SIRTIFY_ALLOWED_USERS` to one or more comma-separated Tailscale logins, then run the installer again.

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

