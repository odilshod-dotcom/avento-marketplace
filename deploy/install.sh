#!/usr/bin/env bash
# AVENTO installer for Ubuntu Server 22.04 / 24.04. Run from the project folder as root:  sudo bash deploy/install.sh
# Safe to re-run: it updates the code and restarts the service, and never overwrites /etc/avento/avento.env or the database.
set -euo pipefail

[ "$(id -u)" -eq 0 ] || { echo "Run as root: sudo bash deploy/install.sh"; exit 1; }
SRC="$(cd "$(dirname "$0")/.." && pwd)"
APP=/opt/avento

echo "==> Packages (nginx, ufw, curl, rsync)"
apt-get update -y
apt-get install -y nginx ufw curl rsync ca-certificates

echo "==> Node.js 24"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
node -v

echo "==> Service user and folders"
id avento >/dev/null 2>&1 || useradd --system --home /var/lib/avento --shell /usr/sbin/nologin avento
install -d -o avento -g avento -m 750 /var/lib/avento /var/backups/avento
install -d -m 755 "$APP" /etc/avento

echo "==> Application code -> $APP"
rsync -a --delete --exclude node_modules --exclude data --exclude .env --exclude test "$SRC"/ "$APP"/
chown -R root:root "$APP"
(cd "$APP" && npm ci --omit=dev)

echo "==> Configuration"
if [ ! -f /etc/avento/avento.env ]; then
  ADMIN_PW="$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)Aa1"
  cat > /etc/avento/avento.env <<ENV
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
DB_PATH=/var/lib/avento/avento.db
BACKUP_DIR=/var/backups/avento
BACKUP_KEEP=14
SESSION_DAYS=14
LOG_LEVEL=info
TRUST_PROXY=true
# Set HTTPS=true after you enable TLS (see docs/UBUNTU.md). With plain HTTP, sign-in cookies must not be marked Secure.
HTTPS=false
ADMIN_EMAIL=admin@avento.local
ADMIN_PASSWORD=$ADMIN_PW
ENV
  chown root:avento /etc/avento/avento.env; chmod 640 /etc/avento/avento.env
  echo "    Created /etc/avento/avento.env (admin password is inside; change ADMIN_EMAIL there before first start if you like)."
else
  echo "    Keeping existing /etc/avento/avento.env"
fi

echo "==> Database migrations"
sudo -u avento env $(grep -v '^#' /etc/avento/avento.env | xargs) bash -c "cd $APP && node src/migrate.js && node src/seed.js"

echo "==> systemd"
install -m 644 "$APP"/deploy/avento.service /etc/systemd/system/avento.service
install -m 644 "$APP"/deploy/avento-backup.service /etc/systemd/system/avento-backup.service
install -m 644 "$APP"/deploy/avento-backup.timer /etc/systemd/system/avento-backup.timer
systemctl daemon-reload
systemctl enable --now avento.service avento-backup.timer
systemctl restart avento.service

echo "==> nginx"
install -m 644 "$APP"/deploy/nginx-avento.conf /etc/nginx/sites-available/avento
ln -sf /etc/nginx/sites-available/avento /etc/nginx/sites-enabled/avento
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

echo "==> Firewall (SSH + web only)"
ufw allow OpenSSH >/dev/null
ufw allow 'Nginx Full' >/dev/null
ufw --force enable

sleep 2
curl -fsS http://127.0.0.1:3000/api/health && echo
echo
echo "Done. Open http://<server-ip>/  — admin panel at /admin/ (login: see ADMIN_EMAIL / ADMIN_PASSWORD in /etc/avento/avento.env)."
