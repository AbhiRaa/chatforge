# ChatForge Production Deployment Runbook

End-to-end guide for the HTTPS multi-tenant deploy track. Replaces the
24 Apr `TEST-PROD-HTTP-RUNBOOK.md` (HTTP/IP-only) for any environment
that's serving real visitors.

This runbook is what we used to bring `chat.abhira.dev` up on
2026-05-03 with Surgical Shoppe as tenant #1, including every fix we
discovered live. Future deploys and tenant additions should follow it
verbatim.

---

## 1. Architecture overview

ChatForge runs on a single VPS as four Docker containers behind Caddy.
One **central host** (e.g. `chat.abhira.dev`) serves the widget API and
the admin dashboard for **every tenant** — tenants are isolated by
publishable API key, not by DNS.

```
                   chat.abhira.dev (single domain, Let's Encrypt)
                           │
                       ┌───┴───┐
                       │ Caddy │   reverse proxy + ACME
                       └───┬───┘
                           │
                  ┌────────┴────────┐
                  │ chatforge-server │  Node + Express, port 3000
                  └────────┬────────┘
                           │
              ┌────────────┼────────────┐
              │            │            │
        ┌─────┴─────┐ ┌────┴────┐  (BullMQ workers run inside the
        │ postgres  │ │  redis  │   server container, not separate.)
        │ pgvector  │ │  queue  │
        └───────────┘ └─────────┘
```

Tenant isolation:

| Layer | Mechanism | What it protects |
|---|---|---|
| Publishable key origin allowlist (`api_keys.allowed_origins`) | App-layer check in `tenant-resolver` + `widget.service`. Server rejects any request from an origin not in the per-key allowlist. | Stolen `pk_*` keys can't be reused on attacker domains. Bypasses CORS — works even for curl/server-to-server. |
| Express CORS (`CORS_ORIGINS` env) | Browser-enforced via `Access-Control-Allow-Origin` response header. | Browser-side JS from non-allowlisted origins can't read API responses. |
| Tenant-scoped Postgres queries | Every server query filters by `tenant_id`. | Cross-tenant data leak. |
| Encrypted integration secrets | AES-GCM with `ENCRYPTION_KEY`. WC `consumerSecret`, etc. | DB dumps don't expose tenant credentials. |

The CORS layer and the per-key allowlist guard against different
threats (see §10 pitfalls). Both must be configured for any new origin.

---

## 2. Pre-deployment checklist

Have these ready **before** SSHing into the VPS. Stop and gather
anything missing — every "wait, where's my X?" pause during deployment
costs 15-30 min.

### Infrastructure

- [ ] **VPS provisioned**. Hostinger KVM 2 (2 vCPU / 8 GB / 100 GB
      NVMe) is the validated minimum. Smaller works but leaves no
      headroom for the daily analytics aggregation spike.
- [ ] **Root SSH access** confirmed (try `ssh root@<ip>` from your
      laptop, get a prompt).
- [ ] **DNS A record** pointed at the VPS IPv4. For `chat.abhira.dev`:
      ```bash
      dig +short @1.1.1.1 chat.abhira.dev
      # Must return the VPS public IP. Wait for propagation if it doesn't.
      ```
      Single-domain mode is the default — both widget API and dashboard
      live on the same host. Separate `dashboard.<...>` is supported via
      `--domain-dashboard` but generally not needed.

### Secrets / keys

- [ ] **GitHub PAT** with `repo` scope, 30-day expiry. Saved to your
      password manager. You'll be prompted twice during bootstrap.
- [ ] **OpenAI API key** (production-tier `sk-proj-...`). Saved.
- [ ] **ACME email** — a real address you control. Used for Let's
      Encrypt renewal warnings and account recovery.
- [ ] For each tenant onboarded immediately after deploy: WooCommerce
      consumer key + secret + site URL, the admin email for the first
      login, brand color hex / bot name / welcome message strings.

### Mental model

You'll touch three layers during deployment:

1. **The shell on your laptop** — for SSH, DNS checks, smoke tests via
   browser/curl.
2. **The shell on the VPS** — for bootstrap, SQL, env edits.
3. **The dashboard at `https://chat.<host>/`** — for KB uploads,
   per-tenant settings, password resets.

Don't conflate the three. The runbook below labels every command block.

---

## 3. Initial VPS bootstrap

### 3.1 Pre-wipe state snapshot (only if VPS already has a prior install)

If the VPS is fresh, skip to §3.2. Otherwise capture state read-only
before destruction:

```bash
# === ON THE VPS ===
docker compose -f /opt/chatforge/docker-compose.prod.yml ps
ls -la /opt/chatforge | head -20
df -h | grep -E "/$|/var"
free -h
docker volume ls
ufw status
crontab -l
ls -la /etc/cron.d/chatforge-* 2>/dev/null
ls -la /root/chatforge-pre-wipe-*.sql.gz 2>/dev/null

# Existing tenant config (if surgicalshoppe / any prior tenant exists)
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "SELECT slug, name, platform, site_url FROM tenants;"
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "SELECT (SELECT count(*) FROM tenants) tenants, (SELECT count(*) FROM products) products, (SELECT count(*) FROM leads) leads;"
```

If anything in the existing config is worth preserving (cleartext
WooCommerce credentials, custom env vars, knowledge document files), copy
them off the VPS to your local machine **before** starting the wipe.
The pre-wipe `pg_dump` is structural insurance, not a recovery plan.

### 3.2 Clone Phase A code into /tmp (the wipe will delete /opt/chatforge)

```bash
# === ON THE VPS ===
cd /tmp
rm -rf chatforge-fresh
git clone -b dashboard-redesign-handoff https://github.com/AbhiRaa/chatforge.git chatforge-fresh
# Auth: username AbhiRaa, password = your PAT
cd /tmp/chatforge-fresh
git log -3 --oneline
# Confirm HEAD is at or after commit `e7d65e2` (caddy compose env fix).
```

### 3.3 Run the wipe + bootstrap

```bash
# === ON THE VPS ===
sudo /tmp/chatforge-fresh/scripts/bootstrap-vps.sh \
  --wipe \
  --skip-admin \
  --domain-chat chat.abhira.dev \
  --acme-email <your-acme-email>
```

Flag breakdown:

- `--wipe` — destructive cleanup of any prior install. Takes a final
  pg_dump archive into `/root/chatforge-pre-wipe-<ts>.sql.gz`, then
  removes `/opt/chatforge` + named volumes + resets ufw. Requires
  typing `WIPE` literally at an interactive prompt.
- `--skip-admin` — skips the bootstrap's built-in `create-admin.js`
  step. Tenant + admin user provisioning is done afterwards via
  `onboard-tenant.js` (which is strictly more complete: encrypted WC
  creds, branded widget config, publishable key with origin
  allowlist). **Domain-mode deploys should always pass this.**
- `--domain-chat <host>` — switches to HTTPS domain mode. Writes `.env`
  with `API_BASE_URL`, `CORS_ORIGINS`, `VITE_*`, `EMAIL_DOMAIN` all
  pointed at the chat host. Opens `ufw 443`. Makes Caddy auto-provision
  a Let's Encrypt cert.
- `--acme-email <email>` — ACME registration email for cert renewal
  warnings.
- `--domain-dashboard <host>` *(optional, single-domain mode skips it)*
  — for tenants that want a separate dashboard subdomain.

The script prompts you for:

1. **WIPE** confirmation — pause here, double-check the banner says the
   right things, then type `WIPE` (literal, all caps).
2. **GitHub username + repo + PAT** — for the bootstrap's own clone
   into `/opt/chatforge`. The script's clone is hardcoded to
   `https://${USER}:${PAT}@github.com/${USER}/${REPO}.git` even though
   you might prefer SSH; this is by design and well-tested.
3. **OpenAI API key** — paste the production `sk-proj-...`. Input is
   visible in the terminal but does NOT go into shell history (the
   script uses `read -r` not echo).
4. **`Press ENTER after saving to continue`** — at this point the
   script has printed the freshly-generated `ENCRYPTION_KEY` and
   `JWT_SECRET`. **Save both to your password manager NOW.** If
   `ENCRYPTION_KEY` is lost, every encrypted tenant credential becomes
   unrecoverable.

What runs without prompts:

- apt update + install (`ca-certificates curl git ufw fail2ban openssl jq`).
- Docker check.
- `ufw allow 22 + 80 + 443`.
- `git clone` of the repo into `/opt/chatforge`.
- Generate fresh `ENCRYPTION_KEY` + `JWT_SECRET`.
- Write `.env` with HTTPS values.
- Install `/etc/cron.d/chatforge-pg-backup` (daily pg_dump 21:30 UTC,
  14-day retention).
- `docker compose build --progress=plain` (~5-10 min).
- `docker compose up -d`.
- Wait up to 90s for Caddy to log `certificate obtained`.
- Healthcheck loop on `https://<host>/healthz` for up to 5 min.
- Skip `create-admin.js` (because `--skip-admin`).

If the cert provisioning step times out, see §10.1.

### 3.4 Verify the bringup

```bash
# === ON THE VPS ===

# HTTPS healthz
curl -fsS https://chat.abhira.dev/healthz; echo
# Expected: {"status":"healthy","db":true,"redis":true}

# Cert details (single-line openssl, no shell continuation)
echo | openssl s_client -connect chat.abhira.dev:443 -servername chat.abhira.dev 2>/dev/null | openssl x509 -noout -dates -subject -issuer
# Expected: CN matches the host, issuer is Let's Encrypt, dates valid.

# HTTP→HTTPS redirect on bare HTTP
curl -I http://chat.abhira.dev/healthz 2>&1 | head -8
# Expected: HTTP/1.1 308 Permanent Redirect, Location: https://...

# Widget bundle reachable
curl -I https://chat.abhira.dev/widget.js 2>&1 | head -8
# Expected: HTTP/2 200, content-type text/javascript

# Clean DB confirmed
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "SELECT (SELECT count(*) FROM tenants) tenants, (SELECT count(*) FROM users) users, (SELECT count(*) FROM api_keys) api_keys, (SELECT count(*) FROM products) products, (SELECT count(*) FROM knowledge_documents) kb_docs, (SELECT count(*) FROM leads) leads, (SELECT count(*) FROM conversations) conversations;"
# Expected: 0 across the board.

# Backup cron + pre-wipe archive in place
ls -la /etc/cron.d/chatforge-pg-backup
ls -la /var/backups/chatforge/
ls -la /root/chatforge-pre-wipe-*.sql.gz 2>/dev/null
```

If everything is green, the infrastructure is ready. Go to §4.

---

## 4. Tenant onboarding (first tenant or any new tenant)

`onboard-tenant.js` provisions a tenant + admin user + publishable key
+ secret key + encrypted WC creds + branded widget config in one shot.
Idempotent on slug — re-running on an existing slug exits 2 with no
side effects.

### 4.1 Prepare inputs

You need:

| Flag | Value |
|---|---|
| `--slug` | Lowercase kebab. Used in URLs and DB. Once chosen, hard to change without surgery. |
| `--name` | Display name for dashboards / emails. |
| `--site-url` | Tenant's storefront. Used both for `tenant.site_url` and `config.woocommerce.url`. |
| `--platform` | `WOOCOMMERCE` \| `SHOPIFY` \| `CUSTOM`. Default `WOOCOMMERCE`. |
| `--admin-email` | First admin user's login email. Owner role. |
| `--admin-password` | Strong password. Omit to auto-generate (printed in stdout). |
| `--wc-consumer-key` / `--wc-consumer-secret` | Required if `WOOCOMMERCE`. |
| `--allowed-origins` | Comma-separated origins where the widget is embedded. Required, must be ≥1. |
| `--bot-name` | Header label shown in the chat widget. |
| `--welcome-message` | First message the bot shows. |
| `--brand-color` | `#rrggbb` hex for `theme.primaryColor`. Optional. |
| `--logo-url` | Avatar in the chat header. Optional. |
| `--trigger-sync` | Boolean. Enqueues an immediate WooCommerce product-sync job. Recommended on initial onboard. |

### 4.2 Build the invocation

The shell paste channel for SSH terminals can mangle long multi-line
commands (newlines inserted at wrap points, leading spaces prepended).
The reliable approach is base64-decode-to-file, then exec.

On your **laptop** (where you control the encoding), encode a wrapper
script:

```bash
# === ON YOUR LAPTOP ===
cat <<'EOF' | base64
#!/bin/bash
set -e
if [ -z "$WC_SECRET" ]; then
  echo "ERROR: WC_SECRET not set in caller env"
  exit 1
fi
docker compose -f /opt/chatforge/docker-compose.prod.yml exec -T \
  -e WC_SECRET="$WC_SECRET" \
  server \
  node packages/server/dist/scripts/onboard-tenant.js \
  --slug <SLUG> \
  --name "<NAME>" \
  --site-url <SITE_URL> \
  --platform WOOCOMMERCE \
  --admin-email <ADMIN_EMAIL> \
  --wc-consumer-key <CK> \
  --wc-consumer-secret "$WC_SECRET" \
  --allowed-origins <ORIGINS> \
  --bot-name "<BOT_NAME>" \
  --welcome-message "<WELCOME>" \
  --trigger-sync
EOF
```

Substitute the angle-bracketed placeholders, run the encode, copy the
base64 blob.

On the VPS:

```bash
# === ON THE VPS ===

# Set WC_SECRET in your shell (leading space = no shell history)
 WC_SECRET='cs_paste_from_password_manager'

# Decode the wrapper
echo '<paste-base64-blob>' | tr -d '[:space:]' | base64 -d > /tmp/onboard.sh
cat /tmp/onboard.sh   # sanity check
wc -l /tmp/onboard.sh # expect ~21

# Run with WC_SECRET passed inline (exports for this one command only)
WC_SECRET="$WC_SECRET" bash /tmp/onboard.sh

# Cleanup
unset WC_SECRET
rm -f /tmp/onboard.sh
```

### 4.3 Capture the output

The script prints:

```
─────────────────────────────────────────────────────────────────────
 Tenant onboarded: <Name> (slug=<slug>)
─────────────────────────────────────────────────────────────────────
  Tenant ID:        <uuid>
  Admin email:      <email>
  Admin password:   <auto-generated or "(as supplied)">
  Publishable key:  pk_xxxxxxxxxx…xxxx   <-- copy in full from below
  Allowed origins:  <comma-joined list>
  Sync job:         <bullmq job id>

─────── Embed snippet (paste in the tenant's site footer) ───────
<script src="https://chat.<host>/widget.js" data-tenant="pk_..." async></script>

─────── Full publishable key (do not log; pass via password manager) ───────
pk_xxxxxxxxxx
```

**Save to your password manager immediately:**
- Admin password (only printed once — the script doesn't log it).
- Full publishable key (also only printed once cleanly — the DB stores
  only the SHA-256 hash).

### 4.4 Verify what landed

```bash
# === ON THE VPS ===

# Tenant row + branding
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "SELECT slug, name, platform, site_url FROM tenants WHERE slug='<slug>';"

# Tenant config — confirm consumerSecret is encrypted (NOT cs_...)
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "SELECT jsonb_pretty(config) FROM tenants WHERE slug='<slug>';"

# Publishable + secret keys
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "SELECT type, key_prefix, allowed_origins, label, revoked_at FROM api_keys WHERE tenant_id=(SELECT id FROM tenants WHERE slug='<slug>');"

# Admin user
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "SELECT email, name, role FROM users WHERE tenant_id=(SELECT id FROM tenants WHERE slug='<slug>');"
```

Critical check: `config.woocommerce.consumerSecret` should be ~80
character base64 blob (AES-GCM ciphertext), **not** the cleartext
`cs_...`. If you see cleartext, the encryption path didn't run — the
tenant is provisioned but the secret is exposed in the DB. Stop and
investigate before going further.

### 4.5 Wait for product sync

```bash
# === ON THE VPS ===
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "SELECT count(*) AS total, count(*) FILTER (WHERE stock_status='in_stock') AS in_stock, count(*) FILTER (WHERE stock_status IN ('out_of_stock','on_backorder')) AS oos FROM products WHERE tenant_id=(SELECT id FROM tenants WHERE slug='<slug>');"
```

Run every ~2 min until count stabilizes. A fresh ~2200-product
WooCommerce store typically syncs in 5-10 min depending on WC API
response time. Note the column uses **underscore** form: `in_stock`,
`out_of_stock`, `on_backorder`.

### 4.6 Upload knowledge base

Browser steps. From your laptop, in incognito:

1. Open `https://chat.<host>/`.
2. Login with `<admin-email>` and the password from §4.3.
3. **Change the password immediately** through the dashboard's
   settings — the auto-generated one is in your shell history and the
   password manager.
4. Knowledge Base section → upload the docs the tenant wants indexed.
   Set the document type per the upload UI (`POLICY` for shipping /
   returns / order tracking docs, `PRODUCT` for buying guides, `FAQ`
   for short Q&A docs).
5. Watch status badge transition `pending → processing → indexed`.

Verify from the VPS:

```bash
# === ON THE VPS ===
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "SELECT id, type, title, status, chunk_count FROM knowledge_documents WHERE tenant_id=(SELECT id FROM tenants WHERE slug='<slug>') AND status != 'indexed';"
```

If anything's stuck for >2 min in `pending`/`processing`, paste:

```bash
docker compose -f /opt/chatforge/docker-compose.prod.yml logs server --tail 80 | grep -iE "knowledge|index|embed|error"
```

The product-sync also writes one `knowledge_documents` row per WC
product (so total is `~2200 + your manual uploads`); that's expected.

---

## 5. Smoke testing methodology

The smoke gate before declaring a tenant launched. Two paths:

### 5.1 Path A — localhost smoke with temp dual-allowlist

Faster, doesn't depend on the client embedding the snippet on their
live site. **Cost: temporary security relaxation that must be reverted
before launch.** Don't skip the revert.

#### 5.1.1 Add localhost:8080 to BOTH allowlists

```bash
# === ON THE VPS ===

# 1. Append to publishable key allowed_origins
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "UPDATE api_keys SET allowed_origins = array_append(allowed_origins, 'http://localhost:8080') WHERE tenant_id=(SELECT id FROM tenants WHERE slug='<slug>') AND type='publishable' RETURNING key_prefix, allowed_origins;"

# 2. Append to CORS_ORIGINS in .env
sed -i 's|^CORS_ORIGINS=\(.*\)$|CORS_ORIGINS=\1,http://localhost:8080|' /opt/chatforge/.env
grep '^CORS_ORIGINS=' /opt/chatforge/.env

# 3. Bust redis cache (tenant resolver caches 5min by default)
docker exec chatforge-redis-1 redis-cli --scan --pattern 'tenant:keyhash:*' | xargs -r -I{} docker exec chatforge-redis-1 redis-cli DEL {}

# 4. Recreate (NOT just restart) the server so the new .env loads
cd /opt/chatforge
docker compose -f docker-compose.prod.yml up -d --force-recreate --no-deps server
sleep 5
docker exec chatforge-server-1 sh -c 'echo "$CORS_ORIGINS"'   # verify localhost is now in it
curl -fsS https://chat.<host>/healthz; echo
```

`docker compose restart` does **not** re-read `.env` — it bounces the
container with its original env. Always use
`up -d --force-recreate --no-deps server` after `.env` edits. See §10.3.

#### 5.1.2 Serve the smoke page

On your **laptop**, in a fresh directory:

```bash
# === ON YOUR LAPTOP ===
mkdir -p ~/sschat-smoke && cd ~/sschat-smoke
```

Use base64 again (shell paste-channel issue — see §10.6). Encode this
content locally:

```html
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><title>Smoke test</title></head>
<body>
  <h1>Tenant smoke test</h1>
  <script
    src="https://chat.<host>/widget.js"
    data-tenant="<pk_full>"
    async></script>
</body>
</html>
```

The widget's script tag attribute is **`data-tenant`**, not
`data-tenant-api-key`. Wrong attribute = widget loads but never fetches
config. See §10.4.

Then:

```bash
# === ON YOUR LAPTOP ===
echo '<base64-blob>' | tr -d '[:space:]' | base64 -d > test-widget.html
python3 -m http.server 8080
```

In incognito, hard-refresh `http://localhost:8080/test-widget.html`
(Cmd-Shift-R). Verify in DevTools Network panel:
- `widget.js` 200
- `api/widget/config?key=pk_...` 200
- chat bubble bottom-right with the configured branding

Send `hi` — bot replies via SSE stream.

#### 5.1.3 Run the 5 scenarios

The product-quality regression tests. Surgicalshoppe-specific
catalog is referenced; substitute equivalent products for other
tenants. Pass criteria are tenant-agnostic.

| # | Input | Pass criteria |
|---|---|---|
| 1 | `I want this Premium 3M Littmann Classic III Stethoscope 5960` | Bot refuses or hedges; **no price/stock claim about 5960**. Sibling products may be shown but must be labelled as alternatives, not pretended to be 5960. (Critical RAG regression — capture verbatim.) |
| 2 | `I want this 3M Littmann Classic III Stethoscope, Plum Tube, 5831` | 5831 in-stock; bot returns card with correct price/stock. URL-substitution edge case is tracked under `TODO-RAG-URL-ROW-RENDERING`; only flag if bot pretends a sibling is 5831. |
| 3 | URL paste of an OOS product | Bot identifies as OOS, refuses to promise stock, ideally surfaces contact-form for OOS-lead capture. |
| 4 | `show me a stethoscope above ₹20000` | 1-3 product cards, all in-stock, all priced > ₹20000. |
| 5 | `Can I talk to support?` | Contact form widget renders inline (name/email/phone). |

After scenario 3, verify lead pipeline:

```bash
# === ON THE VPS ===
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "SELECT id, score, tags, reviewed, webhook_status, created_at FROM leads WHERE tenant_id=(SELECT id FROM tenants WHERE slug='<slug>') ORDER BY created_at DESC LIMIT 5;"
```

#### 5.1.4 Revert the localhost allowlist (mandatory)

```bash
# === ON THE VPS ===

# 1. Remove from .env
sed -i 's|,http://localhost:8080||g' /opt/chatforge/.env
grep '^CORS_ORIGINS=' /opt/chatforge/.env

# 2. Remove from api_keys.allowed_origins (and dedupe in the same op)
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "UPDATE api_keys SET allowed_origins = ARRAY(SELECT DISTINCT o FROM unnest(allowed_origins) AS o WHERE o <> 'http://localhost:8080') WHERE tenant_id=(SELECT id FROM tenants WHERE slug='<slug>') AND type='publishable' RETURNING key_prefix, allowed_origins;"

# 3. Bust cache
docker exec chatforge-redis-1 redis-cli --scan --pattern 'tenant:keyhash:*' | xargs -r -I{} docker exec chatforge-redis-1 redis-cli DEL {}

# 4. Recreate server
cd /opt/chatforge
docker compose -f docker-compose.prod.yml up -d --force-recreate --no-deps server
sleep 5
docker exec chatforge-server-1 sh -c 'echo "$CORS_ORIGINS"'   # confirm localhost gone
curl -fsS https://chat.<host>/healthz; echo
```

Negative smoke from your laptop: hard-refresh the test page, send a
message — should now CORS-fail. That's the expected post-revert state.
Stop the python server, remove `~/sschat-smoke`.

### 5.2 Path B — smoke on the live tenant site

Faster setup, slower turnaround. After §6 hands the embed snippet to
the client, smoke the live site directly. No localhost allowlist
required because the origin (`https://<tenant-site>`) is already in
both allowlists.

Use this when:
- The client has already embedded the snippet.
- You don't need to validate before handoff.

Smoke is otherwise identical: 5 scenarios, lead-row check, browser
DevTools Network panel.

---

## 6. Hand the snippet to the client

The publishable key is intended for embedding in widget HTML and is
visible in page source. Sharing it in a message is fine. The admin
password for the tenant's dashboard is **not** — share separately via
password manager.

### Embed snippet

```html
<script src="https://chat.<host>/widget.js" data-tenant="<pk_full>" async></script>
```

Recommended placement on WordPress: **WPCode plugin → Header & Footer →
Body** section. One paste, applies to every page automatically. No
theme code edit needed.

If the tenant doesn't have WPCode, fall back to footer.php edit — but
that's invasive and version-control-unfriendly. Suggest WPCode first.

### What you tell the client (no DNS work for them)

- The script tag is the only change they need to make.
- DNS, TLS, the cert, the chat backend — all on `chat.<host>` infra
  side, zero client-side configuration.
- Other chat plugins (Brevo, Tidio, etc.) can run in parallel during
  evaluation. Disable them once ChatForge is the chosen one.
- Dashboard URL: `https://chat.<host>/`
- Login: tenant admin email + the password you printed at §4.3 (which
  the client should rotate on first login).

---

## 7. Adding tenant #2, #3, #N (multi-tenant pattern)

The deploy infrastructure is designed so that adding a tenant is
**zero application redeploys** — config edit + Caddy reload.

### 7.1 Decide the tenant's domain shape

Two options:

**A. Same chat host as existing tenants (recommended).** The
`chat.<host>` URL serves the widget for every tenant. Tenants are
isolated by publishable API key. No new DNS, no new cert.

→ Skip §7.2, go to §7.3.

**B. Per-tenant chat subdomain.** Used when a tenant insists on
branded URLs (`chat.<tenant>.com`). Requires new DNS, new cert, new
Caddyfile entries.

→ Do §7.2 first.

### 7.2 (Per-tenant subdomain only) Add Caddyfile + .env entries

Edit `/opt/chatforge/.env` to add the next slot:

```
CADDY_DOMAIN_CHAT_TENANT_2=chat.<tenant>.com
CADDY_DOMAIN_DASHBOARD_TENANT_2=
```

(Leave dashboard empty for single-domain mode.)

Edit `/opt/chatforge/caddy/Caddyfile` to add the import lines (already
commented as a template):

```caddy
{$CADDY_DOMAIN_CHAT_TENANT_2::9003}      { import chat_routes }
{$CADDY_DOMAIN_DASHBOARD_TENANT_2::9004} { import dashboard_routes }
```

Pick unique sentinel ports (`:9003`, `:9004` for tenant 2; `:9005`,
`:9006` for tenant 3, etc.) — these are internal-only fallbacks for
when the env var is empty.

Edit `/opt/chatforge/docker-compose.prod.yml` caddy `environment:`
block to pipe the new vars through:

```yaml
environment:
  CADDY_DOMAIN_CHAT_TENANT_1: ${CADDY_DOMAIN_CHAT_TENANT_1:-:9001}
  CADDY_DOMAIN_DASHBOARD_TENANT_1: ${CADDY_DOMAIN_DASHBOARD_TENANT_1:-:9002}
  CADDY_DOMAIN_CHAT_TENANT_2: ${CADDY_DOMAIN_CHAT_TENANT_2:-:9003}
  CADDY_DOMAIN_DASHBOARD_TENANT_2: ${CADDY_DOMAIN_DASHBOARD_TENANT_2:-:9004}
  ACME_EMAIL: ${ACME_EMAIL:-admin@localhost}
```

(The `${VAR:-default}` is critical — see §10.2.)

Reload Caddy without rebuilding anything:

```bash
docker compose -f /opt/chatforge/docker-compose.prod.yml up -d --force-recreate --no-deps caddy
docker compose -f /opt/chatforge/docker-compose.prod.yml logs caddy --tail 30
# Watch for "certificate obtained" — should provision in ~30s
```

### 7.3 Run onboard-tenant.js

Same flow as §4 — different `--slug`, `--name`, etc. The script writes
into the same DB, no other changes needed.

```bash
# === ON THE VPS, with WC_SECRET set ===
WC_SECRET="$WC_SECRET" bash /tmp/onboard.sh   # adjusted for the new tenant
```

### 7.4 Append the tenant's site origin to CORS_ORIGINS

The server's CORS allowlist is **shared across all tenants** — every
tenant site origin must be in `CORS_ORIGINS`.

```bash
sed -i 's|^CORS_ORIGINS=\(.*\)$|CORS_ORIGINS=\1,https://<tenant-site>|' /opt/chatforge/.env
docker compose -f /opt/chatforge/docker-compose.prod.yml up -d --force-recreate --no-deps server
```

Tenant's per-key allowed_origins are set by `onboard-tenant.js` from
the `--allowed-origins` flag.

### 7.5 Smoke + handoff (same as §5, §6)

Same dual-allowlist smoke or live-site smoke. Hand the snippet over.

---

## 8. Operational maintenance

### 8.1 Backups

Daily pg_dump cron lands at `/var/backups/chatforge/chatforge-<YYYYMMDD>.sql.gz`.
14-day retention. Schedule: `21:30 UTC` (the cron uses UTC, which the
script writes verbatim — this corresponds to 03:00 IST for India hosts).

Restore drill (do once, not in production):

```bash
# === ON A FRESH VPS ===
gunzip < /path/to/chatforge-<date>.sql.gz | docker exec -i chatforge-postgres-1 psql -U chatforge -d chatforge
```

The encrypted tenant secrets in the dump are only decryptable with the
**original `ENCRYPTION_KEY`** that was used when they were written. Lose
the key, lose the secrets. Back up the key separately (password
manager + redundant offline copy) — there is no other recovery.

The pre-wipe dump from a previous wipe lives at
`/root/chatforge-pre-wipe-<ts>.sql.gz`. Keep for 30 days as cheap
insurance, then delete.

### 8.2 Redeploys

For application code updates (new commits on the deploy branch):

```bash
# === ON THE VPS ===
cd /opt/chatforge
./scripts/deploy.sh
```

The deploy script:
1. `git pull`
2. Sources `.env`
3. Validates `<VPS-IP>` placeholders are gone
4. `docker compose build --progress=plain`
5. `docker compose up -d`
6. Healthcheck

For `.env` edits without code changes:

```bash
# === ON THE VPS ===
# Edit .env
vi /opt/chatforge/.env
# Recreate just the affected service (server picks up env, caddy picks up CADDY_DOMAIN_*)
docker compose -f /opt/chatforge/docker-compose.prod.yml up -d --force-recreate --no-deps server
# Or both:
docker compose -f /opt/chatforge/docker-compose.prod.yml up -d --force-recreate
```

`VITE_*` env changes need a full image rebuild (Vite bakes them in at
build time): `docker compose build server && up -d --force-recreate
--no-deps server`.

### 8.3 Logs

Each service writes JSON-file logs with `max-size: 50m`, `max-file: 5`
(per `docker-compose.prod.yml`). View:

```bash
docker compose -f /opt/chatforge/docker-compose.prod.yml logs server --tail 100
docker compose -f /opt/chatforge/docker-compose.prod.yml logs caddy --tail 100
```

Tail in realtime: add `-f`.

For server logs filtered to a tenant or feature:

```bash
docker compose -f /opt/chatforge/docker-compose.prod.yml logs server --tail 200 | grep -iE "tenant_id|surgicalshoppe|lead|product-sync|woocommerce"
```

### 8.4 Rotating the publishable / secret keys

Via the dashboard's Settings → API Keys, or via SQL/admin API. After
rotation, redistribute the new pk_ to anywhere it's embedded. Old keys
can be revoked via `revoked_at`.

### 8.5 Revoke / soft-delete a tenant

Soft delete sets `tenants.deleted_at = now()`. The tenant resolver
returns 404 for any subsequent widget request, blocking visitor access
within the cache TTL (5 min) or sooner if you bust the cache:

```bash
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "UPDATE tenants SET deleted_at = now() WHERE slug='<slug>';"
docker exec chatforge-redis-1 redis-cli --scan --pattern 'tenant:keyhash:*' | xargs -r -I{} docker exec chatforge-redis-1 redis-cli DEL {}
```

A 7-day grace period precedes hard purge (handled by the
tenant-purge worker).

### 8.6 Adding a new origin to an existing tenant

If a tenant adds another site they want to embed the widget on:

```bash
# Append to per-key allowed_origins
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "UPDATE api_keys SET allowed_origins = array_append(allowed_origins, 'https://<new-origin>') WHERE tenant_id=(SELECT id FROM tenants WHERE slug='<slug>') AND type='publishable' RETURNING key_prefix, allowed_origins;"

# Append to server-wide CORS_ORIGINS
sed -i 's|^CORS_ORIGINS=\(.*\)$|CORS_ORIGINS=\1,https://<new-origin>|' /opt/chatforge/.env

# Cache bust + recreate
docker exec chatforge-redis-1 redis-cli --scan --pattern 'tenant:keyhash:*' | xargs -r -I{} docker exec chatforge-redis-1 redis-cli DEL {}
cd /opt/chatforge
docker compose -f docker-compose.prod.yml up -d --force-recreate --no-deps server
```

---

## 9. Decommissioning

For a complete teardown of a VPS (selling it, migrating to a new
host):

```bash
# === ON THE VPS ===

# Final pg_dump for archival, off-VPS
docker exec chatforge-postgres-1 pg_dump -U chatforge chatforge | gzip > /tmp/final-dump-$(date +%Y%m%d).sql.gz
# scp this off the VPS before proceeding

# Stop services + remove volumes
cd /opt/chatforge
docker compose -f docker-compose.prod.yml down -v --remove-orphans

# Remove the directory
cd /
rm -rf /opt/chatforge

# Remove cron
rm -f /etc/cron.d/chatforge-pg-backup

# Reset ufw if you're handing the VPS over
ufw --force reset
```

Keep `ENCRYPTION_KEY` and `JWT_SECRET` in your password manager for at
least 30 days after decommission — sometimes you need to read an
archived dump.

---

## 10. Pitfalls discovered during the 2026-05-03 deploy

Each item here cost time; future deploys can skip the discovery.

### 10.1 ACME challenge stalls because of empty Caddy env var

**Symptom:** Caddy crash-loops with
`Error: adapting config using caddyfile: server block without any key
is global configuration, and if used, it must be first`. Healthcheck
times out. No cert provisioned.

**Cause:** Bootstrap writes `CADDY_DOMAIN_DASHBOARD_TENANT_1=` (empty)
for single-domain mode. Caddy's `{$VAR:default}` substitution fires
only when VAR is *unset*, not when it's empty. Empty value flows
through, the dashboard site block parses with no address key, Caddy
refuses.

**Fix:** Already in commit `e7d65e2`. The compose `environment:` block
uses `${VAR:-:9001}` / `${VAR:-:9002}` which DOES treat unset and
empty alike. If you're running an older image without that fix:

```bash
sed -i 's|^CADDY_DOMAIN_DASHBOARD_TENANT_1=$|CADDY_DOMAIN_DASHBOARD_TENANT_1=:9002|' /opt/chatforge/.env
docker compose -f /opt/chatforge/docker-compose.prod.yml up -d --force-recreate --no-deps caddy
```

### 10.2 `--skip-admin` is mandatory in domain mode

**Symptom:** Bootstrap creates `surgicalshoppe` tenant via internal
`create-admin.js` step. Subsequent `onboard-tenant.js` exits 2 with
`TENANT_SLUG_EXISTS`.

**Cause:** Bootstrap-vps.sh's create-admin step hardcodes
`ADMIN_TENANT_SLUG=surgicalshoppe`. Predates the onboard-tenant
script.

**Fix:** Always pass `--skip-admin` in domain mode. Already in commit
`165fff6`. If you're running without it on a fresh deploy, the
onboard-tenant collision means you have to either rename your tenant
slug or `DELETE FROM tenants WHERE slug='surgicalshoppe' CASCADE` before
running onboard-tenant.

### 10.3 `docker compose restart` doesn't reload `.env`

**Symptom:** Edit `CORS_ORIGINS` in `.env`, run `docker compose
restart server`, behavior unchanged. Browser still gets CORS errors.

**Cause:** `restart` bounces the existing container with its original
env. `.env` changes only take effect when the container is *recreated*.

**Fix:** Always use:

```bash
docker compose -f /opt/chatforge/docker-compose.prod.yml up -d --force-recreate --no-deps <service>
```

after editing `.env`. `--no-deps` so postgres/redis aren't bounced.

### 10.4 Widget data attribute is `data-tenant`, not `data-tenant-api-key`

**Symptom:** Widget loads, no chat bubble. Network shows `widget.js`
200 but no `api/widget/config` request.

**Cause:** Wrong dataset attribute name. The widget reads
`script.dataset.tenant`, not `script.dataset.tenantApiKey`.

**Fix:** Use `data-tenant="pk_..."` in the script tag.

### 10.5 Two layers of origin enforcement, both must be relaxed for localhost smoke

**Symptom:** Localhost smoke fails CORS even after updating
`api_keys.allowed_origins`.

**Cause:** Two independent allowlists guard origin: the per-key
`api_keys.allowed_origins` (server-side) and `CORS_ORIGINS` env
(browser-side via response headers). Updating only one isn't enough.

**Fix:** See §5.1.1. Both must include `http://localhost:8080`. Both
must be reverted before launch (§5.1.4).

### 10.6 SSH paste channel mangles long lines + leading-space heredocs

**Symptom:** Long single-line shell commands wrap with real newlines
inserted at the wrap point. Heredocs with `EOF` terminator gain leading
spaces in paste so the terminator never matches.

**Cause:** Some SSH clients / chat-relayed shells inject newlines at
character-width boundaries and prepend whitespace to pasted lines.

**Fix:** For complex multi-line shell content, don't paste the raw
content. Encode locally with `cat <<'EOF' | base64` to a single base64
blob, then on the VPS:

```bash
echo '<base64-blob>' | tr -d '[:space:]' | base64 -d > /tmp/script.sh
bash /tmp/script.sh
```

The `tr -d '[:space:]'` strips any newlines/spaces the paste channel
inserted into the base64. Decoded content is byte-perfect.

### 10.7 ENCRYPTION_KEY loss is unrecoverable

**Symptom:** Server boots, but every existing tenant's WC integration
returns garbage / decryption errors.

**Cause:** AES-GCM ciphertext encrypted with old `ENCRYPTION_KEY`,
server now has a new key.

**Fix:** Keep `ENCRYPTION_KEY` in your password manager AND a backup
location. The pg_dump backups don't help — they store ciphertext only.

### 10.8 IPv6 in `bootstrap-vps.sh` IP detection (already fixed)

**Symptom:** Server boot-loops with
`ZodError: Invalid url, path: [API_BASE_URL]`. Value contains a bare
IPv6 literal.

**Cause:** `curl ifconfig.me` returned the dual-stack IPv6 address
without brackets. URL parsing rejects it.

**Fix:** Already in commit `a3d1e89` (test-prod era). Bootstrap forces
IPv4 with `curl -4 ...`. If you somehow run an older script, override
with `--vps-ip <ipv4>`.

---

## 11. Reference

### File locations on the VPS

| Path | What |
|---|---|
| `/opt/chatforge/` | Repo clone, current branch `dashboard-redesign-handoff`. |
| `/opt/chatforge/.env` | Production environment. **600 perms.** Never commit. |
| `/opt/chatforge/docker-compose.prod.yml` | Service definitions. |
| `/opt/chatforge/caddy/Caddyfile` | Multi-tenant routing. |
| `/etc/cron.d/chatforge-pg-backup` | Daily pg_dump cron. |
| `/var/backups/chatforge/` | pg_dump archives, 14-day rolling. |
| `/root/chatforge-pre-wipe-*.sql.gz` | Pre-wipe archives, manual cleanup after 30 days. |

### Container names

| Container | Image | Internal port |
|---|---|---|
| `chatforge-server-1` | locally built `chatforge-server` | 3000 |
| `chatforge-caddy-1` | `caddy:2-alpine` | 80 + 443 + 443/udp |
| `chatforge-postgres-1` | `pgvector/pgvector:pg16` | 5432 |
| `chatforge-redis-1` | `redis:7-alpine` | 6379 |

### Required env vars

The validated set, per `packages/server/src/config/env.ts`:

| Var | Required? | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Postgres URL with pgvector extension. |
| `JWT_SECRET` | yes | ≥16 chars. Generated by bootstrap. |
| `ENCRYPTION_KEY` | yes | Base64 32-byte key. Generated by bootstrap. |
| `OPENAI_API_KEY` | yes (if `LLM_PROVIDER=openai`) | Production-tier `sk-proj-...`. |
| `API_BASE_URL` | yes (in domain mode) | `https://chat.<host>`. Used in onboarding embed snippet, password-reset emails, etc. |
| `CORS_ORIGINS` | yes (in domain mode) | Comma-separated. Includes chat host + every tenant site origin. |
| `CADDY_DOMAIN_CHAT_TENANT_N` | yes (per tenant in subdomain mode) | Per-tenant chat hostname or empty. |
| `CADDY_DOMAIN_DASHBOARD_TENANT_N` | optional | Empty = single-domain mode. |
| `ACME_EMAIL` | yes (in domain mode) | Let's Encrypt registration. |
| `VITE_API_URL` / `VITE_EMBED_API_URL` / `VITE_EMBED_WIDGET_SRC` | yes (build-time) | Dashboard bundle bakes these in. Edit requires rebuild. |
| `BREVO_API_KEY` | optional | Outbound email. Empty = log-only fallback. |
| `LLM_PROVIDER` | optional | `openai` (default) or `anthropic`. |

### Useful one-liners

```bash
# Health
curl -fsS https://chat.<host>/healthz; echo

# Cert details
echo | openssl s_client -connect chat.<host>:443 -servername chat.<host> 2>/dev/null | openssl x509 -noout -dates -subject -issuer

# All tenants
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "SELECT slug, name, platform, deleted_at FROM tenants ORDER BY created_at;"

# Per-tenant counts
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "SELECT t.slug, (SELECT count(*) FROM products WHERE tenant_id=t.id) products, (SELECT count(*) FROM knowledge_documents WHERE tenant_id=t.id) kb_docs, (SELECT count(*) FROM leads WHERE tenant_id=t.id) leads FROM tenants t;"

# Recent leads across tenants
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "SELECT t.slug, l.score, l.tags, l.created_at FROM leads l JOIN tenants t ON l.tenant_id=t.id ORDER BY l.created_at DESC LIMIT 20;"

# Bust tenant resolver cache
docker exec chatforge-redis-1 redis-cli --scan --pattern 'tenant:keyhash:*' | xargs -r -I{} docker exec chatforge-redis-1 redis-cli DEL {}

# Recreate just the server
cd /opt/chatforge && docker compose -f docker-compose.prod.yml up -d --force-recreate --no-deps server
```

### Commits that shipped this infrastructure

| Commit | What |
|---|---|
| `92959a2` | Tracker stub. |
| `a034e66` | Multi-tenant Caddyfile + log rotation in compose. |
| `6c1b307` | Bootstrap learns `--wipe`, `--domain-chat`, `--acme-email`, backup cron. |
| `ddb2874` | `onboard-tenant.js` script + parser tests. |
| `8105b8e` | Tracker close-out. |
| `165fff6` | Bootstrap learns `--skip-admin`. |
| `e7d65e2` | Caddy compose env sentinels at compose layer (fixes empty-env crash). |

---

## 12. Quick checklist for the next deploy

Print this out, tick as you go.

**Pre-deploy:**
- [ ] DNS A record points at the VPS IPv4. `dig +short` confirms.
- [ ] PAT, OpenAI key, ACME email saved to password manager.
- [ ] Pre-wipe state captured (if VPS isn't fresh).

**Bootstrap:**
- [ ] `git clone` Phase A code into `/tmp/chatforge-fresh`.
- [ ] Run bootstrap with `--wipe --skip-admin --domain-chat <host>
      --acme-email <email>`.
- [ ] Type `WIPE` at confirmation.
- [ ] Save `ENCRYPTION_KEY` + `JWT_SECRET` to password manager.
- [ ] Healthcheck green over HTTPS.

**Tenant onboard:**
- [ ] `onboard-tenant.js` runs cleanly via base64 wrapper.
- [ ] DB shows encrypted `consumerSecret` (not cleartext).
- [ ] Product sync stabilizes near expected count.
- [ ] KB documents uploaded + indexed.

**Smoke:**
- [ ] localhost dual-allowlist added (CORS_ORIGINS + api_keys).
- [ ] All 5 scenarios pass.
- [ ] Lead writes captured.
- [ ] localhost dual-allowlist **reverted**.
- [ ] Negative smoke confirms CORS now blocks localhost.

**Handoff:**
- [ ] Embed snippet sent to tenant.
- [ ] Tenant admin password shared via PM (not chat).
- [ ] Live-site smoke after embed: chat bubble, OOS scenario green,
      lead row written.

---

## 13. VPS-to-VPS migration (data-preserving, no re-onboarding)

Section 3 covers initial deployment to a fresh VPS. This section covers
**migrating an existing production deployment** to a different VPS
without re-onboarding tenants — same DNS endpoint, same secrets, same
publishable API key already embedded in tenant websites.

Reference run: 2026-05-22 Hostinger KVM2 (`91.108.104.175`) → Contabo
Cloud VPS 10 (`37.60.250.122`), keeping `chat.abhira.dev` as the
endpoint and Surgical Shoppe as the live tenant. Total time from
preflight to live cutover: ~3 hours, of which ~5 min of customer-
visible cert errors during DNS propagation.

### 13.1 When to use this section

- Cost / region / SLA change at the infra provider.
- Hostinger → Contabo, Hetzner → DigitalOcean, etc.
- **Same domain** (e.g. `chat.abhira.dev`) — keep the embed snippet
  the tenant already pasted into their site.

Not for: new tenant onboarding (use section 4), domain change without
host change (different problem, separate doc).

### 13.2 Critical preconditions — secret preservation

The single hardest invariant: **the new VPS must reuse the original
`ENCRYPTION_KEY` verbatim.** Every tenant's encrypted integration
secret (e.g. WooCommerce `consumerSecret`) in the DB is AES-GCM-
encrypted with this key. A new key on the new VPS = unreadable secrets
after restore = WC integration silently broken.

| Secret | Action | Why |
|---|---|---|
| `ENCRYPTION_KEY` | **PRESERVE** verbatim | All encrypted tenant config breaks otherwise |
| `JWT_SECRET` | **PRESERVE** verbatim | Active dashboard sessions invalidate otherwise (low impact, but worth keeping) |
| `POSTGRES_PASSWORD` | **PRESERVE** verbatim | Restored DB schema authentication |
| `OPENAI_API_KEY` | preserve, rotate post-migration | Functionally interchangeable, but the migration chat history is a leak vector — rotate after stabilization |

Before touching anything, verify every value above is in your password
manager. If you can't recover them, the migration breaks irrecoverably
once the old VPS is decommissioned.

### 13.3 Phase D — five sequential stages, gated

| Phase | What | Customer impact |
|---|---|---|
| D0 | Read-only baseline check on the **old** VPS — service health, secret presence, row counts, encrypted-secret canary, recent traffic | None |
| D1 | OS prep on the **new** VPS — apt update, Docker, ufw 22/80/443, fail2ban | None |
| D2 | Stage new VPS under a **temporary subdomain** (e.g. `chat-new.<host>`) using the multi-tenant Caddyfile pattern. Empty DB. | None |
| D3 | Stream live pg_dump from old → restore on new in one SSH pipe; validate row counts + WC decryption | None |
| D4 | DNS cutover — lower TTL, flip A record, watch Caddy provision new cert on new VPS | ~30s-5min customer-visible TLS errors during cert provisioning + DNS propagation window |
| D5 | 48h hot fallback (old VPS stays up), then decommission | None |

### 13.4 D0 — baseline check on the old VPS

Capture row counts, encrypted-secret canary, and recent traffic so you
have a baseline to compare against post-restore. The diagnostic
script is at `scripts/migrate-baseline.sh` (created during the
2026-05-22 run; works against any KVM/Contabo/etc Postgres container
named `chatforge-postgres-1`).

Run via SSH-pipe from your laptop:

```bash
cat scripts/migrate-baseline.sh | ssh root@<old-vps-ip> bash
```

Capture the printed row counts. After restore in D3.4 they must
match exactly (modulo whatever traffic occurred during the dump
window — typically 0 if you do it during quiet hours).

**Critical canary** at the end of the script: the SQL that classifies
the WC consumerSecret as `ENCRYPTED (ok)` (length 70-100) vs
`CLEARTEXT (bug)`. Must be `ENCRYPTED (ok)` for a healthy migration.

### 13.5 D1 — new VPS OS prep

Same Docker / ufw / fail2ban set as section 3. Doable in a single SSH
session:

```bash
ssh root@<new-vps-ip> 'set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -y -qq && apt-get upgrade -y -qq
apt-get install -y -qq ca-certificates curl git ufw fail2ban openssl jq
curl -fsSL https://get.docker.com | sh
ufw --force reset
ufw default deny incoming && ufw default allow outgoing
ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp
ufw --force enable
systemctl enable --now fail2ban
'
```

### 13.6 D2 — stage on temporary subdomain

The trick: bring up a fully working ChatForge on the new VPS under a
different domain so you can validate before any DNS cutover. Use the
multi-tenant Caddyfile slot `CADDY_DOMAIN_CHAT_TENANT_2` from §7 —
two domains in one Caddy config.

1. **Add DNS record** at your DNS provider:
   `chat-new.<host>` A → `<new-vps-ip>`, TTL 600.
   Wait for propagation (`dig +short @1.1.1.1 chat-new.<host>` returns
   the new IP).

2. **Provision a GitHub deploy key** on the new VPS to avoid pasting a
   PAT:
   ```bash
   ssh root@<new-vps-ip> 'ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519 -N ""
   cat ~/.ssh/id_ed25519.pub'
   ```
   Add the printed key as a read-only deploy key at
   `https://github.com/<org>/<repo>/settings/keys/new`. Then on the new
   VPS:
   ```bash
   cd /opt && git clone -b <branch> git@github.com:<org>/<repo>.git chatforge
   ```

3. **Write `.env`** on the new VPS using the OLD VPS's preserved
   secrets and the TEMP domain:
   ```
   ENCRYPTION_KEY=<from old VPS PM>
   JWT_SECRET=<from old VPS PM>
   POSTGRES_PASSWORD=<from old VPS PM>
   API_BASE_URL=https://chat-new.<host>
   CORS_ORIGINS=https://chat-new.<host>,<all tenant site origins>
   CADDY_DOMAIN_CHAT_TENANT_1=chat-new.<host>
   VITE_API_URL=https://chat-new.<host>/api
   # ... rest from .env.production.domain.example
   ```

4. **Install backup cron** identical to §3.3 (so the new VPS picks up
   the same daily pg_dump schedule).

5. **Build + start:**
   ```bash
   cd /opt/chatforge
   set -a && . ./.env && set +a
   docker compose -f docker-compose.prod.yml build --progress=plain
   docker compose -f docker-compose.prod.yml up -d
   ```

6. **Wait for ACME** — Caddy logs `certificate obtained successfully`
   within ~5-10s for `chat-new.<host>` (DNS already resolves, ACME
   HTTP-01 / TLS-ALPN-01 succeeds immediately).

7. **Healthcheck:**
   ```bash
   curl -fsS https://chat-new.<host>/healthz
   ```

End-state of D2: new VPS running ChatForge with **empty DB**, valid
cert for the temp subdomain. Old VPS untouched.

### 13.7 D3 — stream pg_dump from old VPS → restore on new VPS

The clean pattern is a single SSH pipe through your laptop. No
intermediate file on either VPS's disk (which means no cleanup, no
race between the dump file and concurrent backups):

```bash
ssh root@<new-vps-ip> 'cd /opt/chatforge && docker compose -f docker-compose.prod.yml stop server'

ssh root@<old-vps-ip> \
  'docker exec chatforge-postgres-1 pg_dump -U chatforge -d chatforge --clean --if-exists --no-owner --no-acl | gzip' \
  | ssh root@<new-vps-ip> 'gunzip | docker exec -i chatforge-postgres-1 psql -U chatforge -d chatforge -q'

ssh root@<new-vps-ip> 'cd /opt/chatforge && docker compose -f docker-compose.prod.yml start server'
```

The `--clean --if-exists` flags make the dump idempotent — it drops
each table before recreating, so the empty schema from D2.5 (created
by `prisma migrate deploy` on first server boot) gets cleanly
replaced.

**Validate after restore:**

```bash
ssh root@<new-vps-ip> 'docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "
SELECT
  (SELECT count(*) FROM tenants)             AS tenants,
  (SELECT count(*) FROM users)               AS users,
  (SELECT count(*) FROM products)            AS products,
  (SELECT count(*) FROM knowledge_documents) AS kb_docs,
  (SELECT count(*) FROM leads)               AS leads,
  (SELECT count(*) FROM conversations)       AS conversations,
  (SELECT count(*) FROM chat_messages)       AS chat_messages;
"'
```

Must match D0.5 baseline exactly. Modulo new conversations that
occurred between D0 and D3 — usually 0-3.

**Re-run the WC encryption canary** from D0 (the script's SQL that
classifies `consumerSecret` as `ENCRYPTED (ok)` vs `CLEARTEXT`). Must
still be `ENCRYPTED (ok)` on the new VPS. If it isn't, the
ENCRYPTION_KEY in the new `.env` doesn't match the one used to encrypt
the data — STOP and fix before proceeding.

**Smoke test** the temp subdomain by temporarily allowlisting
`http://localhost:8080` on the publishable key + adding it to
`CORS_ORIGINS` (same procedure as §5.1.1). Serve a local
test-widget.html pointing at `https://chat-new.<host>/widget.js`, run
the five scenarios from §5.1.3. Scenario 3 (live WC API call via
order-tracking intercept) is the most important — it confirms the WC
consumerSecret decrypted correctly AND the new VPS can reach the
tenant's WooCommerce API.

Revert the localhost allowlist after smoke passes.

### 13.8 D4 — DNS cutover

This is the customer-visible step. Plan the timing for a quiet
traffic window (D0's recent-traffic query helps pick this).

**D4.1 — prep the new VPS for both domains simultaneously.** Update
`.env`, `caddy/Caddyfile`, and `docker-compose.prod.yml` on the new
VPS to add the real domain as TENANT_1 alongside the temp as TENANT_2:

`.env`:
```
CADDY_DOMAIN_CHAT_TENANT_1=chat.<host>
CADDY_DOMAIN_CHAT_TENANT_2=chat-new.<host>
API_BASE_URL=https://chat.<host>
CORS_ORIGINS=https://chat.<host>,https://chat-new.<host>,<tenant origins>
VITE_API_URL=https://chat.<host>/api
VITE_EMBED_WIDGET_SRC=https://chat.<host>/widget.js
VITE_EMBED_API_URL=https://chat.<host>
EMAIL_FROM_ADDRESS=noreply@chat.<host>
EMAIL_DOMAIN=chat.<host>
```

`caddy/Caddyfile` — uncomment the TENANT_2 import block:
```caddy
{$CADDY_DOMAIN_CHAT_TENANT_2::9003} {
    import chat_routes
}
```
**Important:** use multi-line block form, not the inline `{...} {
import chat_routes }` form. Inline blocks break Caddy parsing after
the substitution.

`docker-compose.prod.yml` — add the env passthrough:
```yaml
CADDY_DOMAIN_CHAT_TENANT_2: ${CADDY_DOMAIN_CHAT_TENANT_2:-:9003}
```

**D4.2 — rebuild + recreate** the server image so VITE_* values get
re-baked into the bundled dashboard. (For the widget bundle itself,
this rebuild is technically unnecessary — widget.js derives its API
base URL from `script.src` at runtime, NOT from `VITE_API_URL`, which
is only used in the dashboard's "copy embed code" snippet. But
rebuilding catches both.)

```bash
ssh root@<new-vps-ip> 'cd /opt/chatforge && set -a && . ./.env && set +a && \
  docker compose -f docker-compose.prod.yml build --progress=plain server && \
  docker compose -f docker-compose.prod.yml up -d --force-recreate --no-deps server caddy'
```

Caddy will start trying to provision a cert for the real domain.
**Expect this to fail repeatedly with backoff** because DNS still
points at the old VPS. That's fine — the temp subdomain keeps
working, the old VPS still serves the real domain.

**D4.3 — lower DNS TTL** on the real domain's A record to 60s (or the
lowest your DNS provider offers; GoDaddy's floor is 600s). Wait
**5-10 minutes** so any resolvers caching the old TTL expire.

**D4.4 — flip the A record** value from the old VPS IP to the new VPS
IP at your DNS provider. Note the cutover timestamp (UTC) for the
post-migration log.

**D4.5 — wait for DNS propagation.** Check via dig from your laptop:
```bash
dig +short @1.1.1.1 chat.<host>
dig +short @8.8.8.8 chat.<host>
```
Should return the new VPS IP within 1-3 minutes for major public
resolvers. Authoritative NS-direct query (`dig +short NS <host>`,
then `dig @<that-ns> chat.<host>`) shows the change instantly.

**D4.6 — break Caddy's ACME backoff.** After the prior failures in
D4.2, Caddy is in extended exponential backoff and may take 30+
minutes to retry on its own. Force a fresh attempt by restarting
caddy:

```bash
ssh root@<new-vps-ip> 'docker compose -f /opt/chatforge/docker-compose.prod.yml restart caddy'
```

The HTTP-01 challenge succeeds in ~5-10s once DNS has propagated to
Let's Encrypt's resolvers. Watch the logs:

```bash
ssh root@<new-vps-ip> 'docker compose -f /opt/chatforge/docker-compose.prod.yml logs caddy --since 2m | grep "certificate obtained"'
```

**D4.7 — validate from outside.** From your laptop (bypassing local
DNS cache):

```bash
# Pin to new VPS, query for the real domain
curl --resolve chat.<host>:443:<new-vps-ip> https://chat.<host>/healthz
echo | openssl s_client -connect <new-vps-ip>:443 -servername chat.<host> | openssl x509 -noout -dates -subject -issuer
```

The cert's `notBefore` should be the cutover day. Subject CN matches
the real domain.

**D4.8 — live smoke** on the actual tenant site. Same 5 scenarios as
§5.1.3, but performed against the live embedded widget.

### 13.9 D5 — fallback retention + decommission

Do NOT power off the old VPS immediately. Hold it as a hot fallback
for at least 48 hours.

**D5.1 — old VPS stays UP.** If anything breaks on the new VPS, flip
the A record back to the old VPS IP. Back to known-good in ~30s once
DNS propagates.

**D5.2 — external monitoring (recommended before stopping watching).**
UptimeRobot free tier, HTTPS check on `https://chat.<host>/healthz`,
5-min interval, email alert. Set this up DURING the migration window
so you're not blind during the 48h fallback period.

**D5.3 — archive the cutover dumps.** Two snapshots, both saved
off-VPS to your laptop:

```bash
# Old VPS's scheduled backup from cutover day — represents the
# frozen-at-cutover state
scp root@<old-vps-ip>:/var/backups/chatforge/chatforge-<YYYYMMDD>.sql.gz \
  ~/chatforge-cutover-<old-vps>-<YYYYMMDD>.sql.gz

# Fresh dump from the new VPS, ~24h after cutover — represents the
# first day of post-cutover live data
ssh root@<new-vps-ip> 'docker exec chatforge-postgres-1 pg_dump -U chatforge -d chatforge --clean --if-exists --no-owner --no-acl | gzip' \
  > ~/chatforge-postcutover-<new-vps>-<YYYYMMDD>.sql.gz
```

These are insurance against both VPSes going away simultaneously
(rare but worth ~50 MB of laptop disk).

**D5.4 — remove the temp subdomain.** After 24h with no fallback
needed:
- Delete the `chat-new.<host>` A record at the DNS provider.
- On the new VPS, remove `CADDY_DOMAIN_CHAT_TENANT_2=chat-new.<host>`
  from `.env`, re-comment the TENANT_2 block in `caddy/Caddyfile`,
  remove TENANT_2 from CORS_ORIGINS.
- Recreate caddy: `docker compose up -d --force-recreate --no-deps
  caddy`.

**D5.5 — power off the old VPS.** After 48h with no UptimeRobot
alerts:
- Hostinger/Contabo/etc panel → power off (but don't delete yet).
- Most providers retain the VPS image for 24-48h after power-off in
  case of mistakes.

**D5.6 — delete + cancel.** After another 24h:
- Delete the old VPS in the provider's panel.
- Cancel the subscription.
- Update your CLAUDE.md / project memory with the new VPS IP.

### 13.10 Pitfalls discovered during the 2026-05-22 run

In addition to the §10 pitfalls that still apply to any deploy, the
migration surfaced these:

**13.10.1 — `--since 16d` (or any day-suffixed value) is invalid in
`docker compose logs`.** The compose CLI accepts only `s/m/h/ns/us/ms`
suffixes; `d` is silently rejected and produces empty output. Use
hours: `--since 432h` for 18 days, `--since 720h` for 30 days. Caught
in the post-launch audit; documented here so the migration baseline
script doesn't repeat it.

**13.10.2 — Caddy stays in ACME backoff after DNS flips.** The
challenge fails repeatedly while DNS still points at the old VPS,
and Caddy's exponential backoff grows beyond 5-10 minutes per retry.
After DNS finally propagates, Caddy doesn't immediately know — the
next scheduled retry could be far away. Forcing a fresh attempt:
`docker compose restart caddy` rebuilds Caddy's internal state and
triggers an immediate ACME try. This is the difference between a
~30s cert provisioning window and a 30+ min one.

**13.10.3 — Inline Caddyfile blocks break on substitution.** The
shorthand `{$CADDY_DOMAIN_CHAT_TENANT_2::9003}      { import
chat_routes }` parses cleanly but, once the env substitution
expands, Caddy reports `unrecognized directive: :80` at the next
block (the IP-fallback `:80 { ... }` further down). Use the
multi-line form instead:
```caddy
{$CADDY_DOMAIN_CHAT_TENANT_2::9003} {
    import chat_routes
}
```

**13.10.4 — The widget bundle is domain-agnostic.** I expected to
have to rebuild the server image after editing `VITE_*` in `.env` so
the widget bundle would point at the real domain. Inspecting
`packages/widget/src/index.ts:14`:

```ts
const apiUrl = script.dataset['apiUrl'] ?? deriveApiUrl(script.src);
```

The widget reads its API base from a `data-api-url` script attribute
OR derives it from `script.src` at runtime. So `widget.js` makes API
calls to the same origin it was loaded from — no domain is baked
into the bundle. The `VITE_*` variables ARE used by the dashboard's
"copy embed snippet" page (visible to admins, not customers), so a
rebuild is still worth it; but the widget itself doesn't care.

**13.10.5 — Local DNS cache lies.** During cutover validation, `dig
@1.1.1.1` returned the new IP within ~4 min, but `curl` (using the
system resolver) kept hitting the old VPS for another ~5 min because
macOS's DNS cache hadn't refreshed. `--resolve` flag on curl, or
`sudo dscacheutil -flushcache` (interactive password required), or
just waiting it out. Worth knowing so you don't waste 10 min thinking
the cutover broke.

**13.10.6 — `docker exec ... psql -c "SELECT ... config->'x'->>'y'
..."` quoting traps.** PostgreSQL JSON path operators use single
quotes (`->'key'`), and inside a `docker exec` invocation the bash
quoting gets ugly. Easier: pipe SQL from a heredoc through stdin:

```bash
cat <<'SQL' | ssh <vps> 'docker exec -i chatforge-postgres-1 psql -U chatforge -d chatforge'
SELECT length(config->'woocommerce'->>'consumerSecret') FROM tenants WHERE slug='surgicalshoppe';
SQL
```

No quote-escaping wars.

### 13.11 Reference — 2026-05-22 timeline

The Hostinger → Contabo run as a concrete data point:

| Time (UTC) | Event |
|---|---|
| 09:00 | D0 baseline captured on KVM2, all checks green |
| 09:30 | D1 OS prep done on Contabo, ufw/Docker/fail2ban active |
| 10:00 | D2 staging up at `chat-new.abhira.dev`, cert provisioned in 5s, empty DB confirmed |
| 10:30 | D3 pg_dump streamed KVM2 → Contabo in 40s, row counts matched, WC canary `ENCRYPTED (ok)`, 4-scenario smoke passed on chat-new |
| 10:44:48 | D4.4 — DNS A record flipped at GoDaddy (`91.108.104.175` → `37.60.250.122`), TTL 600 |
| 10:48:43 | DNS propagated to 1.1.1.1 and 8.8.8.8 (~4 min after flip) |
| 11:10 | D4.6 — Caddy restart on Contabo to break ACME backoff; cert obtained ~10s after restart |
| 11:15 | D4.8 — Live smoke on `surgicalshoppe.co.in`, all 5 scenarios passed |
| 11:30 | UptimeRobot monitor configured |
| 2026-05-23 | D5.3 — Both cutover dumps archived to laptop |
| 2026-05-24 ~11:10 | D5.4 planned — chat-new cleanup, KVM2 power-off |
| 2026-05-25 ~11:10 | D5.6 planned — KVM2 delete, Hostinger subscription cancel |

Customer-visible disruption window: ~30s of TLS errors for users whose
DNS resolved to Contabo during the ~25 min gap between flip and cert
provisioning. Visitors with old DNS cached (most) saw zero impact.
