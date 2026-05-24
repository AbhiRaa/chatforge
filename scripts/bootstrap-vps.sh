#!/usr/bin/env bash
# ChatForge VPS bootstrap. Idempotent — safe to re-run after failures.
# State on disk:
#   - /opt/chatforge          : git clone, pulled on re-run
#   - /opt/chatforge/.env     : backed up before overwrite
#   - named docker volumes    : preserved across restarts
#   - ufw + fail2ban          : `ufw reset` only happens on first run
#                               or with --wipe
#
# Two modes:
#
#   IP mode (no flags): writes a HTTP-only .env with API_BASE_URL
#   pinned to the detected public IP. Same as the 24 Apr test-prod
#   bringup; preserved for local-dev and IP-only smoke runs.
#
#       sudo ./bootstrap-vps.sh
#
#   Domain mode (--domain-chat + --acme-email): writes an HTTPS .env
#   with API_BASE_URL pinned to the chat domain, opens port 443, and
#   waits for Caddy to provision a Let's Encrypt cert.
#
#       sudo ./bootstrap-vps.sh \
#         --domain-chat chat.surgicalshoppe.co.in \
#         --domain-dashboard dashboard.surgicalshoppe.co.in \
#         --acme-email ops@surgicalshoppe.co.in
#
#   --wipe (any mode): destructive cleanup of any prior /opt/chatforge
#   install before re-bootstrapping. Takes a final pg_dump archive,
#   then removes the directory + named volumes + resets ufw. Requires
#   typing 'WIPE' at an interactive prompt.
#
#   --vps-ip <addr>: skip auto-detection (useful when running through
#   a session that has trouble reaching ifconfig.me).
#
#   --skip-admin (any mode): don't run the create-admin step. Use this
#   when the first tenant + admin user are going to be provisioned via
#   `onboard-tenant.js` afterwards (which sets WC creds, branding, and
#   a publishable key with origin allowlist all in one shot — strictly
#   more complete than create-admin.js).

set -euo pipefail

# ----- Pretty output -----
red()    { printf "\033[31m%s\033[0m\n" "$*"; }
green()  { printf "\033[32m%s\033[0m\n" "$*"; }
blue()   { printf "\033[34m%s\033[0m\n" "$*"; }
yellow() { printf "\033[33m%s\033[0m\n" "$*"; }

# ----- Parse flags -----
MODE="ip"
DOMAIN_CHAT=""
DOMAIN_DASHBOARD=""
ACME_EMAIL=""
VPS_IP_OVERRIDE=""
WIPE=false
SKIP_ADMIN=false

while [ $# -gt 0 ]; do
  case "$1" in
    --domain-chat)
      MODE="domain"
      DOMAIN_CHAT="$2"
      shift 2
      ;;
    --domain-dashboard)
      DOMAIN_DASHBOARD="$2"
      shift 2
      ;;
    --acme-email)
      ACME_EMAIL="$2"
      shift 2
      ;;
    --vps-ip)
      VPS_IP_OVERRIDE="$2"
      shift 2
      ;;
    --wipe)
      WIPE=true
      shift
      ;;
    --skip-admin)
      SKIP_ADMIN=true
      shift
      ;;
    -h|--help)
      sed -n '2,40p' "$0"
      exit 0
      ;;
    *)
      red "Unknown flag: $1"
      exit 1
      ;;
  esac
done

if [ "$MODE" = "domain" ]; then
  if [ -z "$DOMAIN_CHAT" ] || [ -z "$ACME_EMAIL" ]; then
    red "Domain mode requires --domain-chat AND --acme-email."
    exit 1
  fi
fi

blue "=============================================="
if [ "$MODE" = "domain" ]; then
  blue " ChatForge production VPS bootstrap (HTTPS domain mode)"
  blue "  chat:      $DOMAIN_CHAT"
  if [ -n "$DOMAIN_DASHBOARD" ]; then
    blue "  dashboard: $DOMAIN_DASHBOARD"
  else
    blue "  dashboard: (single-domain — chat host serves both)"
  fi
  blue "  ACME:      $ACME_EMAIL"
else
  blue " ChatForge test-prod VPS bootstrap (HTTP / IP mode)"
fi
if [ "$WIPE" = "true" ]; then
  red  "  --wipe enabled (destructive)"
fi
blue "=============================================="

if [ "$(id -u)" -ne 0 ]; then
  red "Must be run as root. Try: sudo $0 ..."
  exit 1
fi

# ----- Detect VPS public IP -----
# Force IPv4: Hostinger VPS is dual-stack and returns the IPv6
# address first, which fails Zod's URL validation in env.ts because
# a bare IPv6 literal without brackets is not a valid URL.
if [ -n "$VPS_IP_OVERRIDE" ]; then
  VPS_IP="$VPS_IP_OVERRIDE"
else
  VPS_IP=$(curl -4 -fsS https://ifconfig.me 2>/dev/null || curl -4 -fsS https://icanhazip.com 2>/dev/null || echo "")
fi
if [ -z "$VPS_IP" ]; then
  yellow "Couldn't detect VPS IPv4 automatically. Enter manually:"
  read -r VPS_IP
fi
green "Detected VPS IPv4: $VPS_IP"

# ----- WIPE — destructive teardown of any prior install -----
if [ "$WIPE" = "true" ]; then
  echo
  red "*** WIPE MODE — destructive actions follow ***"
  yellow "About to:"
  yellow "  - Run a final pg_dump if any /opt/chatforge postgres is up"
  yellow "  - Stop and remove all docker compose services + volumes"
  yellow "  - Delete /opt/chatforge entirely"
  yellow "  - Reset ufw to a clean baseline"
  echo
  printf "Type WIPE to confirm: "
  read -r confirm
  if [ "$confirm" != "WIPE" ]; then
    red "Aborted."
    exit 1
  fi

  if [ -d /opt/chatforge ] && [ -f /opt/chatforge/docker-compose.prod.yml ]; then
    blue ">> Final pg_dump (best-effort)..."
    DUMP_PATH="/root/chatforge-pre-wipe-$(date -u +%Y%m%d-%H%M%S).sql.gz"
    if docker compose -f /opt/chatforge/docker-compose.prod.yml ps postgres 2>/dev/null | grep -q "Up"; then
      if docker compose -f /opt/chatforge/docker-compose.prod.yml exec -T postgres \
        pg_dump -U chatforge chatforge 2>/dev/null | gzip > "$DUMP_PATH"; then
        green "Wrote $DUMP_PATH"
      else
        yellow "pg_dump failed — continuing wipe anyway."
        rm -f "$DUMP_PATH"
      fi
    else
      yellow "Postgres not running, skipping pre-wipe dump."
    fi

    blue ">> docker compose down -v --remove-orphans..."
    docker compose -f /opt/chatforge/docker-compose.prod.yml down -v --remove-orphans || true
    blue ">> Removing /opt/chatforge..."
    cd /
    rm -rf /opt/chatforge
  else
    yellow "No prior /opt/chatforge install detected, skipping compose teardown."
  fi

  blue ">> docker volume prune (catches orphans)..."
  docker volume prune -f || true

  blue ">> ufw reset to clean baseline..."
  ufw --force reset
  ufw default deny incoming
  ufw default allow outgoing
  ufw allow 22/tcp
  ufw --force enable
  green "Wipe complete."
  echo
fi

# ----- Step 1: System packages -----
blue ">> Step 1/8: Installing system packages..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get upgrade -y
apt-get install -y \
  ca-certificates curl git ufw fail2ban openssl jq

# ----- Step 2: Docker -----
blue ">> Step 2/8: Installing Docker..."
if ! command -v docker > /dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
else
  green "Docker already installed."
fi
if ! docker compose version > /dev/null 2>&1; then
  apt-get install -y docker-compose-plugin
fi
docker --version
docker compose version

# ----- Step 3: Firewall + fail2ban -----
blue ">> Step 3/8: Configuring firewall + fail2ban..."
# Guard ufw reset so re-running the script doesn't briefly drop live
# connections on a healthy box. --wipe already reset above.
if ! ufw status | grep -q "Status: active"; then
  ufw --force reset
  ufw default deny incoming
  ufw default allow outgoing
  ufw allow 22/tcp
  ufw allow 80/tcp
  if [ "$MODE" = "domain" ]; then
    ufw allow 443/tcp
  fi
  ufw --force enable
else
  green "ufw already active."
  # Always ensure 80 is open; ensure 443 is open in domain mode.
  ufw allow 80/tcp || true
  if [ "$MODE" = "domain" ]; then
    ufw allow 443/tcp || true
  fi
fi
ufw status

systemctl enable --now fail2ban
systemctl is-active fail2ban

# ----- Step 4: Interactive prompts -----
blue ">> Step 4/8: Collecting secrets..."

read -r -p "GitHub username (for clone): " GH_USER
read -r -p "GitHub repo name (e.g. chatforge): " GH_REPO
read -r -s -p "GitHub Personal Access Token (ghp_... or github_pat_...): " GH_PAT
echo
read -r -p "OpenAI API key (sk-...): " OPENAI_KEY
# When --skip-admin is set, the admin user + tenant are provisioned
# afterwards via packages/server/dist/scripts/onboard-tenant.js, so
# bootstrap doesn't need email/password at all.
if [ "$SKIP_ADMIN" = "false" ]; then
  read -r -p "Admin email for first login: " ADMIN_EMAIL
  read -r -s -p "Admin password (min 8 chars): " ADMIN_PASSWORD
  echo

  if [ "${#ADMIN_PASSWORD}" -lt 8 ]; then
    red "Admin password too short (< 8 chars)."
    exit 1
  fi
else
  yellow "--skip-admin set; skipping admin email/password prompts."
  ADMIN_EMAIL=""
  ADMIN_PASSWORD=""
fi

# ----- Step 5: Clone repo -----
blue ">> Step 5/8: Cloning repo..."
REPO_DIR="/opt/chatforge"
BRANCH="dashboard-redesign-handoff"

if [ -d "$REPO_DIR/.git" ]; then
  yellow "Repo already cloned at $REPO_DIR. Pulling latest on $BRANCH..."
  cd "$REPO_DIR"
  git fetch origin
  git checkout "$BRANCH" 2>/dev/null || git checkout -b "$BRANCH" "origin/$BRANCH"
  git pull origin "$BRANCH"
else
  git clone "https://${GH_USER}:${GH_PAT}@github.com/${GH_USER}/${GH_REPO}.git" "$REPO_DIR"
  cd "$REPO_DIR"
  git checkout "$BRANCH" 2>/dev/null || git checkout -b "$BRANCH" "origin/$BRANCH"
fi

# ----- Step 6: Build .env -----
blue ">> Step 6/8: Writing .env..."

if [ -f "$REPO_DIR/.env" ]; then
  BAK="$REPO_DIR/.env.bak.$(date +%s)"
  yellow ".env already exists. Backing up to $BAK"
  cp "$REPO_DIR/.env" "$BAK"
fi

ENCRYPTION_KEY=$(openssl rand -base64 32)
JWT_SECRET=$(openssl rand -base64 48)

if [ "$MODE" = "domain" ]; then
  # Single-domain mode: dashboard subdomain empty → chat host serves
  # both. The Caddyfile sentinel-port pattern handles this safely.
  CORS_LIST="https://${DOMAIN_CHAT}"
  if [ -n "$DOMAIN_DASHBOARD" ]; then
    CORS_LIST="${CORS_LIST},https://${DOMAIN_DASHBOARD}"
  fi
  cat > "$REPO_DIR/.env" <<EOF
# Generated by bootstrap-vps.sh (domain mode) on $(date -u +%Y-%m-%dT%H:%M:%SZ)
# HTTPS production deploy — Caddy auto-provisions Let's Encrypt certs.

ENCRYPTION_KEY=${ENCRYPTION_KEY}
JWT_SECRET=${JWT_SECRET}

DATABASE_URL=postgresql://chatforge:chatforge@postgres:5432/chatforge?connection_limit=20&pool_timeout=20
REDIS_URL=redis://redis:6379
BULL_REDIS_URL=redis://redis:6379

API_BASE_URL=https://${DOMAIN_CHAT}

# Append each tenant site origin where the widget is embedded. The
# WordPress site for tenant #1 is the obvious one; add www. and any
# CDN origin if present.
CORS_ORIGINS=${CORS_LIST},https://surgicalshoppe.co.in,https://www.surgicalshoppe.co.in

# --- Caddy multi-tenant routing ---
CADDY_DOMAIN_CHAT_TENANT_1=${DOMAIN_CHAT}
CADDY_DOMAIN_DASHBOARD_TENANT_1=${DOMAIN_DASHBOARD}
ACME_EMAIL=${ACME_EMAIL}

LLM_PROVIDER=openai
OPENAI_API_KEY=${OPENAI_KEY}

# Brevo unset → email module falls back to log-only (password reset
# + invite emails go to server logs). Set BREVO_API_KEY when ready
# for real outbound mail.
BREVO_API_KEY=
EMAIL_FROM_ADDRESS=noreply@${DOMAIN_CHAT}
EMAIL_DOMAIN=${DOMAIN_CHAT}

# Dashboard build-time vars. Vite bakes these into the bundle, so
# any change requires a full rebuild — not just a restart.
VITE_API_URL=https://${DOMAIN_CHAT}/api
VITE_EMBED_WIDGET_SRC=https://${DOMAIN_CHAT}/widget.js
VITE_EMBED_API_URL=https://${DOMAIN_CHAT}

NODE_ENV=production
PORT=3000
COOKIES_SECURE=true

POSTGRES_USER=chatforge
POSTGRES_PASSWORD=chatforge
POSTGRES_DB=chatforge
EOF
else
  # IP-mode (test-prod / local-dev). Identical to the 24 Apr bringup.
  cat > "$REPO_DIR/.env" <<EOF
# Generated by bootstrap-vps.sh (IP mode) on $(date -u +%Y-%m-%dT%H:%M:%SZ)
# HTTP-only deploy — IP-based, no TLS.

ENCRYPTION_KEY=${ENCRYPTION_KEY}
JWT_SECRET=${JWT_SECRET}

DATABASE_URL=postgresql://chatforge:chatforge@postgres:5432/chatforge?connection_limit=20&pool_timeout=20
REDIS_URL=redis://redis:6379
BULL_REDIS_URL=redis://redis:6379

API_BASE_URL=http://${VPS_IP}
CORS_ORIGINS=http://${VPS_IP},http://localhost:5173

LLM_PROVIDER=openai
OPENAI_API_KEY=${OPENAI_KEY}

BREVO_API_KEY=
EMAIL_FROM_ADDRESS=noreply@mail.abhira.dev
EMAIL_DOMAIN=mail.abhira.dev

VITE_API_URL=http://${VPS_IP}/api
VITE_EMBED_WIDGET_SRC=http://${VPS_IP}/widget.js
VITE_EMBED_API_URL=http://${VPS_IP}

NODE_ENV=production
PORT=3000
COOKIES_SECURE=false

POSTGRES_USER=chatforge
POSTGRES_PASSWORD=chatforge
POSTGRES_DB=chatforge
EOF
fi

chmod 600 "$REPO_DIR/.env"

green "=== Secrets written to $REPO_DIR/.env ==="
yellow "*** SAVE THESE TO YOUR PASSWORD MANAGER NOW ***"
yellow "ENCRYPTION_KEY=${ENCRYPTION_KEY}"
yellow "JWT_SECRET=${JWT_SECRET}"
yellow "If ENCRYPTION_KEY is lost, every encrypted tenant credential"
yellow "becomes unrecoverable. Back it up before continuing."
echo
read -r -p "Press ENTER after saving to continue (or Ctrl-C to abort): " _

# ----- Step 7: Backup cron -----
blue ">> Step 7/8: Installing daily pg_dump cron..."
mkdir -p /var/backups/chatforge
chmod 700 /var/backups/chatforge

# Heredoc unquoted so date(1) escapes pass through to cron literally.
# IST 03:00 = UTC 21:30 the prior day; cron runs in system tz which
# on Hostinger Mumbai is UTC by default — schedule in UTC.
cat > /etc/cron.d/chatforge-pg-backup <<'EOF'
# ChatForge daily Postgres backup. Runs as root.
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 21 * * * root cd /opt/chatforge && /usr/bin/docker compose -f docker-compose.prod.yml exec -T postgres pg_dump -U chatforge -d chatforge | gzip > /var/backups/chatforge/chatforge-$(date -u +\%Y\%m\%d).sql.gz 2>> /var/log/chatforge-backup.log
0 22 * * * root /usr/bin/find /var/backups/chatforge -name "chatforge-*.sql.gz" -mtime +14 -delete >> /var/log/chatforge-backup.log 2>&1
EOF
chmod 644 /etc/cron.d/chatforge-pg-backup
green "Backup cron at /etc/cron.d/chatforge-pg-backup (daily 03:00 IST, 14-day retention)."

# ----- Step 8: Build + start + create admin -----
blue ">> Step 8/8: Building + starting services..."
cd "$REPO_DIR"

# Export .env so VITE_* build args substitute into docker-compose
# build.args at build time. set -a makes every subsequent variable
# assignment automatically exported.
set -a
# shellcheck disable=SC1091
. ./.env
set +a

docker compose -f docker-compose.prod.yml build --progress=plain
docker compose -f docker-compose.prod.yml up -d

if [ "$MODE" = "domain" ]; then
  blue "Waiting for Caddy to provision Let's Encrypt cert (up to 90s)..."
  CERT_OK=0
  for _ in $(seq 1 18); do
    if docker compose -f docker-compose.prod.yml logs caddy 2>&1 | \
       grep -qE "(certificate obtained|certificate retrieved|got renewal info)"; then
      CERT_OK=1
      green "Cert provisioned."
      break
    fi
    sleep 5
  done
  if [ "$CERT_OK" -ne 1 ]; then
    yellow "No cert event in logs after 90s. Verify DNS resolution from outside the VPS:"
    yellow "  dig +short ${DOMAIN_CHAT}"
    yellow "  curl -s ifconfig.me"
    yellow "Check Caddy logs:"
    yellow "  docker compose -f docker-compose.prod.yml logs caddy --tail 100"
  fi
fi

blue "Waiting for healthz..."
sleep 5
HEALTH_OK=0
if [ "$MODE" = "domain" ]; then
  HEALTH_URL="https://${DOMAIN_CHAT}/healthz"
else
  HEALTH_URL="http://localhost/healthz"
fi
for i in $(seq 1 60); do
  if curl -fsS "$HEALTH_URL" > /dev/null 2>&1; then
    HEALTH_OK=1
    green "Healthz OK after attempt $i ($HEALTH_URL)."
    break
  fi
  printf "."
  sleep 5
done
echo

if [ "$HEALTH_OK" -ne 1 ]; then
  red "Healthz never responded. Check logs:"
  red "  docker compose -f docker-compose.prod.yml logs --tail=80 server"
  red "  docker compose -f docker-compose.prod.yml logs --tail=80 caddy"
  exit 1
fi

if [ "$SKIP_ADMIN" = "false" ]; then
  blue "Creating first admin..."
  docker compose -f docker-compose.prod.yml exec -T \
    -e ADMIN_EMAIL="$ADMIN_EMAIL" \
    -e ADMIN_PASSWORD="$ADMIN_PASSWORD" \
    -e ADMIN_TENANT_SLUG=surgicalshoppe \
    -e ADMIN_TENANT_NAME='Surgical Shoppe' \
    -e ADMIN_PLATFORM=WOOCOMMERCE \
    server node packages/server/dist/scripts/create-admin.js
else
  yellow "--skip-admin set; expecting onboard-tenant.js to provision the first tenant."
fi

blue "=============================================="
green " Deployment complete."
blue "=============================================="
if [ "$MODE" = "domain" ]; then
  green "  Chat:        https://${DOMAIN_CHAT}/"
  green "  Health:      https://${DOMAIN_CHAT}/healthz"
  if [ -n "$DOMAIN_DASHBOARD" ]; then
    green "  Dashboard:   https://${DOMAIN_DASHBOARD}/"
  else
    green "  Dashboard:   https://${DOMAIN_CHAT}/"
  fi
else
  green "  Dashboard:   http://${VPS_IP}/"
  green "  Tester URL:  http://${VPS_IP}/dev.html"
  green "  Health:      http://${VPS_IP}/healthz"
fi
if [ "$SKIP_ADMIN" = "false" ]; then
  green "  Admin login: ${ADMIN_EMAIL}"
else
  yellow "  Admin login: (run packages/server/dist/scripts/onboard-tenant.js to create)"
fi
blue "=============================================="
blue "  Logs:    docker compose -f docker-compose.prod.yml logs -f server"
blue "  Redeploy: cd /opt/chatforge && ./scripts/deploy.sh"
blue "  Backups: /var/backups/chatforge/  (cron in /etc/cron.d/chatforge-pg-backup)"
blue "=============================================="
