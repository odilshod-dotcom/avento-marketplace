# Running AVENTO on Ubuntu Server

Target: a PC with Ubuntu Server 22.04 or 24.04 LTS, one process (Node + SQLite), nginx in front.
**Status:** these files were written on Windows and have not been run on a real Ubuntu machine. Do the first install while you can watch it, and read any error before re-running (the script is safe to repeat).

## Layout on the server
| Path | What |
|---|---|
| `/opt/avento` | application code (owned by root, read-only to the service) |
| `/etc/avento/avento.env` | settings and the first admin password (mode 640) |
| `/var/lib/avento/avento.db` | the database (SQLite, WAL) |
| `/var/backups/avento` | daily snapshots (newest 14 kept) |

## Install
1. Install Ubuntu Server, enable OpenSSH, give the PC a fixed address (router DHCP reservation or netplan).
2. Copy the project folder to the server, without `node_modules` and `data`:
   `scp -r avento user@SERVER_IP:~/avento`
3. On the server:
   ```
   cd ~/avento
   sudo bash deploy/install.sh
   ```
4. Open `http://SERVER_IP/` from another computer on the network. Staff panel: `/admin/`, partners: `/partner/`.
5. Read the admin password: `sudo grep ADMIN_ /etc/avento/avento.env`. Sign in, then change it from the admin panel.

Do not run `npm run seed:demo` on the server; it refuses in production, by design. Add real categories, partners, services, promotions and company text in the admin panel (Promotions, Website content).

## HTTPS (needed before real customers sign in)
Plain HTTP sends passwords in clear text. With a domain name pointing at the server:
```
sudo apt install certbot python3-certbot-nginx
sudo sed -i 's/server_name _;/server_name your.domain;/' /etc/nginx/sites-available/avento
sudo certbot --nginx -d your.domain
sudo sed -i 's/^HTTPS=false/HTTPS=true/' /etc/avento/avento.env
sudo systemctl restart avento
```
`HTTPS=true` turns on Secure cookies, HSTS and upgrade-insecure-requests. Do not set it while the site is still plain HTTP, or sign-in will not stick.
To reach the site from the internet, forward ports 80 and 443 on the router to the server; keep port 3000 closed (the app listens on 127.0.0.1 only).

## Operations
```
sudo systemctl status avento          # is it running
sudo journalctl -u avento -f          # live logs (JSON lines)
sudo systemctl restart avento
systemctl list-timers avento-backup   # next backup
sudo systemctl start avento-backup    # backup now
```
**Update:** copy the new project folder over, run `sudo bash deploy/install.sh` again. Migrations apply on start. Take a manual backup first.
**Restore:** `sudo systemctl stop avento`, copy a snapshot to `/var/lib/avento/avento.db` (owner `avento`), delete `avento.db-wal` and `avento.db-shm` next to it, `sudo systemctl start avento`.
**Off-machine copy:** the backups sit on the same disk as the database. Copy `/var/backups/avento` to another drive or machine regularly (for example `rsync` to a NAS); a disk failure would otherwise lose both.

## Power and hardware
Use a UPS if you can. SQLite in WAL mode survives a power cut, but the disk may not.
