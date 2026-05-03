#!/usr/bin/env bash
# Re-deploy ChatForge on the VPS. Assumes bootstrap-vps.sh has already
# run (repo cloned at /opt/chatforge, .env written). Safe to re-run.
#
# Usage:
#   ./scripts/deploy.sh                  # full deploy: pull, build, recreate
#   ./scripts/deploy.sh --no-build       # env-only deploy: pull, recreate
#                                          (use after editing .env without
#                                           changing code)
#   ./scripts/deploy.sh --no-pull        # local-changes deploy: skip git pull
#                                          (rare — useful for hotfix testing)
#
# Detects domain mode automatically via CADDY_DOMAIN_CHAT_TENANT_1 in .env
# and:
#   - healthchecks https://<chat-domain>/healthz (catches cert / TLS issues)
#   - prints the real HTTPS URLs in the final banner
# In IP mode (no CADDY_DOMAIN_CHAT_TENANT_1) it falls back to the original
# http://localhost healthcheck and IP-based banner.
set -euo pipefail

# ----- Parse flags -----
DO_PULL=true
DO_BUILD=true
while [ $# -gt 0 ]; do
  case "$1" in
    --no-pull)
      DO_PULL=false
      shift
      ;;
    --no-build)
      DO_BUILD=false
      shift
      ;;
    -h|--help)
      sed -n '2,16p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown flag: $1" >&2
      exit 1
      ;;
  esac
done

cd /opt/chatforge

if [ "$DO_PULL" = "true" ]; then
  echo "=== Pulling latest ==="
  # Pull the currently-checked-out branch from origin specifically, so a
  # `git checkout <other>` on the VPS doesn't accidentally pull a different
  # branch into prod via tracking-branch defaults.
  BRANCH=$(git rev-parse --abbrev-ref HEAD)
  if [ "$BRANCH" = "HEAD" ]; then
    echo "ERROR: VPS git is in detached-HEAD state. Check out a branch first." >&2
    exit 1
  fi
  git pull origin "$BRANCH"
else
  echo "=== Skipping git pull (--no-pull) ==="
fi

if [ ! -f .env ]; then
  echo "ERROR: .env not found at $(pwd)/.env"
  echo "       Run scripts/bootstrap-vps.sh first."
  exit 1
fi

# Source .env so VITE_* build args + ${VAR:-default} substitutions in
# docker-compose.prod.yml see the values, AND so we can detect domain mode
# from CADDY_DOMAIN_CHAT_TENANT_1.
set -a
# shellcheck disable=SC1091
. ./.env
set +a

# Detect deploy mode. Domain mode is keyed off CADDY_DOMAIN_CHAT_TENANT_1
# being set to a real hostname (not the :9001 sentinel from compose's
# ${VAR:-:9001} fallback in IP mode).
DOMAIN_MODE=false
CHAT_DOMAIN=""
if [ -n "${CADDY_DOMAIN_CHAT_TENANT_1:-}" ] && [[ "${CADDY_DOMAIN_CHAT_TENANT_1}" != :* ]]; then
  DOMAIN_MODE=true
  CHAT_DOMAIN="${CADDY_DOMAIN_CHAT_TENANT_1}"
  echo "=== Domain mode: chat=${CHAT_DOMAIN} ==="
else
  echo "=== IP mode (no CADDY_DOMAIN_CHAT_TENANT_1) ==="
fi

# ----- Validate .env hasn't drifted into a known-broken state -----
if [ "$DOMAIN_MODE" = "true" ]; then
  # Domain mode: API_BASE_URL must be HTTPS and match the chat domain.
  if [[ "${API_BASE_URL:-}" != "https://${CHAT_DOMAIN}" ]]; then
    echo "ERROR: domain mode but API_BASE_URL=${API_BASE_URL:-<unset>}" >&2
    echo "       expected: https://${CHAT_DOMAIN}" >&2
    exit 1
  fi
  # CORS_ORIGINS must include the chat domain so the dashboard can talk
  # to its own API. Tenant origins are checked separately via the per-key
  # allowed_origins array on api_keys.
  if [[ "${CORS_ORIGINS:-}" != *"https://${CHAT_DOMAIN}"* ]]; then
    echo "ERROR: domain mode but CORS_ORIGINS doesn't include https://${CHAT_DOMAIN}" >&2
    echo "       current: ${CORS_ORIGINS:-<unset>}" >&2
    exit 1
  fi
else
  # IP mode: catch the test-prod-era footgun of leaving placeholders in.
  if [[ "${VITE_API_URL:-}" == *"<VPS-IP>"* ]] || [[ "${API_BASE_URL:-}" == *"<VPS-IP>"* ]]; then
    echo "ERROR: .env still contains <VPS-IP> placeholders." >&2
    echo "       Replace them with the real VPS public IP before deploying." >&2
    exit 1
  fi
fi

# ----- Build (skip with --no-build for env-only changes) -----
if [ "$DO_BUILD" = "true" ]; then
  echo "=== Building images ==="
  docker compose -f docker-compose.prod.yml build --progress=plain
else
  echo "=== Skipping build (--no-build) ==="
fi

# ----- Recreate containers -----
# --force-recreate so .env changes take effect even when the image hash
# didn't change (docker compose restart would NOT pick up new env vars).
# --no-deps so postgres/redis aren't bounced — only the server container
# (and caddy if its compose config drifted).
echo "=== Recreating services ==="
docker compose -f docker-compose.prod.yml up -d --force-recreate

# ----- Healthcheck -----
echo "=== Waiting for healthz ==="
if [ "$DOMAIN_MODE" = "true" ]; then
  HEALTH_URL="https://${CHAT_DOMAIN}/healthz"
else
  HEALTH_URL="http://localhost/healthz"
fi
echo "    target: ${HEALTH_URL}"

# Give services 10s to come up, then poll up to 30 times (5s each = 2.5 min).
sleep 10
HEALTH_OK=0
for i in $(seq 1 30); do
  if curl -fsS "$HEALTH_URL" > /dev/null 2>&1; then
    HEALTH_OK=1
    echo "Healthz OK after attempt $i."
    break
  fi
  echo "Attempt $i/30: not ready, sleeping 5s..."
  sleep 5
done

if [ "$HEALTH_OK" -ne 1 ]; then
  echo "ERROR: ${HEALTH_URL} never responded. Check container logs:" >&2
  echo "  docker compose -f docker-compose.prod.yml logs --tail=50 server" >&2
  echo "  docker compose -f docker-compose.prod.yml logs --tail=50 caddy" >&2
  if [ "$DOMAIN_MODE" = "true" ]; then
    echo "  # if Caddy is crash-looping or stuck on ACME, check:" >&2
    echo "  docker compose -f docker-compose.prod.yml logs caddy --tail 80 | grep -iE 'error|cert|acme'" >&2
  fi
  exit 1
fi

# ----- Final banner -----
echo ""
echo "=== Deployed ==="
if [ "$DOMAIN_MODE" = "true" ]; then
  echo "  Chat / Dashboard: https://${CHAT_DOMAIN}/"
  echo "  Widget bundle:    https://${CHAT_DOMAIN}/widget.js"
  echo "  Health:           https://${CHAT_DOMAIN}/healthz"
  if [ -n "${CADDY_DOMAIN_DASHBOARD_TENANT_1:-}" ] && [[ "${CADDY_DOMAIN_DASHBOARD_TENANT_1}" != :* ]]; then
    echo "  Dashboard:        https://${CADDY_DOMAIN_DASHBOARD_TENANT_1}/"
  fi
else
  VPS_IP=$(curl -4 -s ifconfig.me 2>/dev/null || curl -4 -s icanhazip.com 2>/dev/null || echo "<VPS-IP>")
  echo "  Dashboard:    http://${VPS_IP}/"
  echo "  Widget test:  http://${VPS_IP}/dev.html"
  echo "  Health:       http://${VPS_IP}/healthz"
fi
