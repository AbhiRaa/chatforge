#!/usr/bin/env bash
# Re-deploy ChatForge on the VPS. Assumes bootstrap-vps.sh has already
# run (repo cloned at /opt/chatforge, .env written). Safe to re-run.
set -euo pipefail

cd /opt/chatforge

echo "=== Pulling latest ==="
git pull

if [ ! -f .env ]; then
  echo "ERROR: .env not found at $(pwd)/.env"
  echo "       Run scripts/bootstrap-vps.sh first."
  exit 1
fi

# Source .env so VITE_* build args + ${VAR:-default} substitutions in
# docker-compose.prod.yml see the values.
set -a
# shellcheck disable=SC1091
. ./.env
set +a

# Fail fast if the user left the placeholder IP in .env.
if [[ "${VITE_API_URL:-}" == *"<VPS-IP>"* ]] || [[ "${API_BASE_URL:-}" == *"<VPS-IP>"* ]]; then
  echo "ERROR: .env still contains <VPS-IP> placeholders."
  echo "       Replace them with the real VPS public IP before deploying."
  exit 1
fi

echo "=== Building images ==="
docker compose -f docker-compose.prod.yml build --progress=plain

echo "=== Starting services ==="
docker compose -f docker-compose.prod.yml up -d

echo "=== Waiting for healthz ==="
# Give the server + caddy 10s to come up, then poll /healthz up to 30 times.
sleep 10
HEALTH_OK=0
for i in $(seq 1 30); do
  if curl -fsS http://localhost/healthz > /dev/null 2>&1; then
    HEALTH_OK=1
    echo "Healthz OK after attempt $i."
    break
  fi
  echo "Attempt $i/30: not ready, sleeping 5s..."
  sleep 5
done

if [ "$HEALTH_OK" -ne 1 ]; then
  echo "ERROR: /healthz never responded. Check container logs:"
  echo "  docker compose -f docker-compose.prod.yml logs --tail=50 server"
  echo "  docker compose -f docker-compose.prod.yml logs --tail=50 caddy"
  exit 1
fi

VPS_IP=$(curl -s ifconfig.me 2>/dev/null || curl -s icanhazip.com 2>/dev/null || echo "<VPS-IP>")
echo ""
echo "=== Deployed ==="
echo "  Dashboard:    http://${VPS_IP}/"
echo "  Widget test:  http://${VPS_IP}/dev.html"
echo "  Health:       http://${VPS_IP}/healthz"
