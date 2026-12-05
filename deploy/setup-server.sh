#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "==> Creating foonpod system user & data directory..."
if ! id -u foonpod >/dev/null 2>&1; then
  useradd --system --home-dir /var/lib/foonpod --shell /usr/sbin/nologin foonpod
fi
mkdir -p /var/lib/foonpod
chown foonpod:foonpod /var/lib/foonpod

echo "==> Installing systemd service..."
install -m 0644 "$DIR/foonpod.service" /etc/systemd/system/foonpod.service
systemctl daemon-reload
systemctl enable foonpod

echo "==> Installing initial binary (if present)..."
if [ -f "$DIR/foonpod" ]; then
  install -m 0755 "$DIR/foonpod" /usr/local/bin/foonpod
  systemctl restart foonpod
fi

echo "==> Configuring passwordless sudo for GitHub Actions deploy..."
cat > /etc/sudoers.d/foonpod-deploy <<'EOF'
niklas ALL=(root) NOPASSWD: /usr/bin/install -m 0755 /tmp/foonpod /usr/local/bin/foonpod, /usr/bin/systemctl restart foonpod
EOF
chmod 0440 /etc/sudoers.d/foonpod-deploy
visudo -cf /etc/sudoers.d/foonpod-deploy

echo "==> Configuring nginx site for foonpod.foonly.dev..."
install -m 0644 "$DIR/nginx.conf" /etc/nginx/sites-available/foonpod
ln -sf /etc/nginx/sites-available/foonpod /etc/nginx/sites-enabled/foonpod
nginx -t
systemctl reload nginx

echo "==> Requesting TLS certificate via Certbot..."
certbot --nginx -d foonpod.foonly.dev --non-interactive --agree-tos --register-unsafely-without-email --redirect || \
  echo "Note: certbot failed (check DNS for foonpod.foonly.dev) — you can re-run: sudo certbot --nginx -d foonpod.foonly.dev"

echo "==> Done! Checking health..."
curl -fsS http://127.0.0.1:8091/api/v1/health && echo ""
