# Sirtify on Ubuntu Server

This deployment keeps Sirtify private: Node listens only on a protected Unix socket, while Tailscale Serve provides the HTTPS endpoint and authenticated user identity. Sirtify opens no TCP port. Do not add a router rule, cloud firewall rule, reverse proxy, Tailscale Funnel, or DynDNS.

## Security model

- Tailscale encrypts transport and restricts which users can reach the server.
- Tailscale Serve terminates HTTPS and passes the authenticated login in a protected identity header.
- Only the `sirtify` service account and the root-run Tailscale daemon can reach `/run/sirtify/sirtify.sock`; ordinary local processes cannot forge that identity at the application boundary.
- Sirtify accepts only its configured hostname and explicit login allowlist.
- State-changing browser requests require a same-origin HTTPS `Origin` header.
- The systemd service has no Linux capabilities and can write only `/var/lib/sirtify`.

Processes already running as root on the Ubuntu server remain trusted. Keep the OS patched and do not install unrelated services on the same host.

## 1. Prepare Ubuntu and Tailscale

The supported baseline is Ubuntu Server 24.04 LTS, Node.js 18 or newer and Tailscale 1.98.9 or newer. Install the normal Ubuntu packages first:

```bash
sudo apt update
sudo apt upgrade -y
sudo apt install -y git nodejs curl
node --version
```

Install Tailscale from its official Linux instructions if it is not installed yet. If this server is already connected to your tailnet, only verify the connection and version:

```bash
tailscale version
tailscale status
```

If the command lists your server and other devices, Tailscale is ready. Do **not** run `tailscale up`, re-authenticate the machine, or configure `tag:sirtify`; none of those actions are required to install Sirtify.

The supplied `tailscale-policy.example.hujson` is optional advanced hardening for administrators who deliberately manage servers as tagged non-user devices. A normal existing Tailscale connection works without it.

If UFW is enabled, do not add a Sirtify rule because the server opens no TCP port. SSH should preferably be allowed only through Tailscale; verify a second SSH session before changing existing firewall access.

## 2. Install Sirtify

Download the clearly labelled **Linux Server** package for the stable v4.2.0 release:

```bash
cd /tmp
curl -fLO https://github.com/mitslab-de/Sirtify/releases/download/v4.2.0/Sirtify-4.2.0-linux-server.tar.gz
tar -xzf Sirtify-4.2.0-linux-server.tar.gz
cd Sirtify-4.2.0-linux-server
sudo ./server/install.sh
```

The installer automatically reads the following values from the existing Tailscale connection:

- the server's exact `*.ts.net` hostname;
- the Tailscale login allowed to open Sirtify.

If automatic detection is not possible, the installer stops safely and asks you to edit `/etc/sirtify/sirtify.env`. Set `SIRTIFY_PUBLIC_HOST` to the exact hostname without `https://` or a path, set `SIRTIFY_ALLOWED_USERS` to one or more comma-separated Tailscale logins, then run the installer again.

## 3. Publish inside the tailnet

```bash
sudo tailscale serve --bg unix:/run/sirtify/sirtify.sock
tailscale serve status
```

Open the HTTPS URL printed by `tailscale serve status`. The hostname must match `SIRTIFY_PUBLIC_HOST`. Serve is private to the tailnet; do **not** enable Funnel.

Useful checks:

```bash
systemctl status sirtify
journalctl -u sirtify -n 100 --no-pager
sudo curl --fail --unix-socket /run/sirtify/sirtify.sock http://localhost/api/ping
sudo stat -c '%A %U:%G %n' /run/sirtify /run/sirtify/sirtify.sock
```

The directory must be accessible only by `sirtify`; the socket must not be writable or connectable by ordinary users.

## Updates

Update to a reviewed release, then rerun the installer and verify the service:

```bash
cd ~/Sirtify
git fetch --tags
git checkout v4.2.0   # replace with the newer reviewed release
sudo ./server/install.sh
sudo systemctl status sirtify --no-pager
```

The installer replaces application files but does not touch `/var/lib/sirtify`. Pinning a reviewed tag or commit is safer than unattended updates from a moving branch.

## Backups

Sirtify retains its normal in-app daily database backups. These are not sufficient if the server disk fails. Create an external archive with:

```bash
sudo ./server/backup.sh /mnt/encrypted-backup/sirtify
```

The script retains archives for 30 days. Store its destination on encrypted storage or copy it to an encrypted off-site backup. Test restoration periodically on a separate machine.

To restore an archive, keep the current data as a recoverable copy:

```bash
sudo systemctl stop sirtify
sudo mv /var/lib/sirtify /var/lib/sirtify.before-restore
sudo install -d -o sirtify -g sirtify -m 0700 /var/lib/sirtify
sudo tar --extract --gzip --file /mnt/encrypted-backup/sirtify/sirtify-YYYY-MM-DDTHHMMSSZ.tar.gz --directory /var/lib/sirtify
sudo chown -R sirtify:sirtify /var/lib/sirtify
sudo systemctl start sirtify
sudo systemctl status sirtify --no-pager
```

Delete `/var/lib/sirtify.before-restore` only after verifying the restored library.

## Troubleshooting

- **`Node.js 18 or newer is required`:** run `sudo apt update && sudo apt install -y nodejs`, check `node --version`, then rerun the installer.
- **`Tailscale 1.98.9 or newer is required`:** update Tailscale using its official Ubuntu repository, check `tailscale version`, then rerun the installer.
- **Tailscale is already connected:** do not run `tailscale up`; `tailscale status` is sufficient.
- **Installer cannot detect the hostname or login:** run `sudoedit /etc/sirtify/sirtify.env`, replace only `SIRTIFY_PUBLIC_HOST` and `SIRTIFY_ALLOWED_USERS`, then rerun `sudo ./server/install.sh`.
- **Phone cannot connect:** enable Tailscale on the phone, confirm it uses the same tailnet, and open exactly the HTTPS URL from `tailscale serve status`.
- **`Host is not allowed`:** ensure `SIRTIFY_PUBLIC_HOST` exactly matches the hostname from `tailscale serve status`, without `https://` or a path, then run `sudo systemctl restart sirtify`.
- **Service does not start:** inspect `sudo journalctl -u sirtify -n 100 --no-pager`; do not work around the error by opening a network port.

## Removing network publication

```bash
sudo tailscale serve --https=443 off
sudo systemctl disable --now sirtify
```

Application data remains in `/var/lib/sirtify` until deliberately removed.

