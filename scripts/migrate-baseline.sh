#!/bin/bash
# VPS migration baseline check — read-only inventory of the source VPS
# before a data-preserving migration to a new host. Captures:
#   - pg_dump archive freshness (so you know how stale the safety net is)
#   - service health (don't migrate a half-broken state)
#   - secret presence in .env (need to copy these to PM verbatim)
#   - git state (so the target VPS deploys the same commit)
#   - row counts (the post-restore validation baseline)
#   - encrypted-secret canary (must be ENCRYPTED to confirm the
#     ENCRYPTION_KEY preservation strategy will work)
#   - disk readiness + recent traffic so you can pick a quiet window
#
# Usage: cat scripts/migrate-baseline.sh | ssh root@<source-vps-ip> bash
#
# No mutations. Safe to run against a live production VPS at any time.
# See docs/deployment/PRODUCTION-DEPLOY-RUNBOOK.md §13.4 for the full
# migration playbook.

set +e

# Tenant ID for the encrypted-secret canary and recent-traffic queries.
# Override per-deployment if migrating a non-surgicalshoppe tenant:
#   TENANT_ID=<uuid> bash scripts/migrate-baseline.sh
TENANT_ID="${TENANT_ID:-acdd1b12-9ec7-403c-8b96-b7d34e908a1c}"

echo "============================================================"
echo "D0.1 — pg_dump archive freshness"
echo "============================================================"
ls -lah /var/backups/chatforge/ 2>/dev/null | tail -8
echo "--- newest dump age ---"
NEWEST=$(ls -t /var/backups/chatforge/*.sql.gz 2>/dev/null | head -1)
if [ -n "$NEWEST" ]; then
  echo "  newest: ${NEWEST}"
  echo "  mtime:  $(stat --printf='%y' "$NEWEST")"
  echo "  size:   $(du -h "$NEWEST" | cut -f1)"
else
  echo "  ERROR: no dumps found — backup cron may not be installed"
fi

echo
echo "============================================================"
echo "D0.2 — service health"
echo "============================================================"
docker compose -f /opt/chatforge/docker-compose.prod.yml ps
echo "--- healthz (via configured CADDY_DOMAIN_CHAT_TENANT_1) ---"
CHAT_HOST=$(grep '^CADDY_DOMAIN_CHAT_TENANT_1=' /opt/chatforge/.env | cut -d= -f2)
if [ -n "$CHAT_HOST" ]; then
  curl -fsS -m 5 "https://${CHAT_HOST}/healthz"; echo
  echo "--- TLS cert expiry ---"
  echo | openssl s_client -connect "${CHAT_HOST}:443" -servername "${CHAT_HOST}" 2>/dev/null \
    | openssl x509 -noout -dates -subject -issuer
fi

echo
echo "============================================================"
echo "D0.3 — secrets present in .env (KEYS ONLY, no values)"
echo "============================================================"
grep -E "^(ENCRYPTION_KEY|JWT_SECRET|OPENAI_API_KEY|DATABASE_URL|POSTGRES_PASSWORD|POSTGRES_USER|POSTGRES_DB|CADDY_DOMAIN_CHAT_TENANT_1|CADDY_DOMAIN_DASHBOARD_TENANT_1|ACME_EMAIL|CORS_ORIGINS|API_BASE_URL|VITE_API_URL|VITE_EMBED_WIDGET_SRC|VITE_EMBED_API_URL|EMAIL_FROM_ADDRESS|EMAIL_DOMAIN|NODE_ENV|PORT|COOKIES_SECURE|LLM_PROVIDER|BREVO_API_KEY)=" \
  /opt/chatforge/.env 2>/dev/null \
  | awk -F= '{
      key=$1; val=$2
      if (key ~ /KEY|SECRET|PASSWORD/) {
        if (length(val)>0) printf "  %-32s = <set, %d chars>\n", key, length(val)
        else printf "  %-32s = <EMPTY>\n", key
      } else {
        printf "  %-32s = %s\n", key, val
      }
    }'

echo
echo "============================================================"
echo "D0.3b — POSTGRES_PASSWORD value (needed verbatim on target VPS)"
echo "============================================================"
# Bootstrap default is 'chatforge'; some installs randomize. Either
# way you need the literal value on the target VPS for DATABASE_URL
# to authenticate against the restored DB.
echo "  Copy this to your password manager BEFORE the migration:"
grep '^POSTGRES_PASSWORD=' /opt/chatforge/.env 2>/dev/null

echo
echo "============================================================"
echo "D0.4 — git state (so target VPS deploys the same commit)"
echo "============================================================"
cd /opt/chatforge 2>/dev/null || { echo "  (no /opt/chatforge — skipping git state)"; exit 0; }
git log -1 --oneline
echo "--- short status ---"
git status --short
echo "--- remote sync ---"
git fetch origin 2>/dev/null
BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null)
git rev-list --left-right --count "origin/${BRANCH}...HEAD" 2>/dev/null

echo
echo "============================================================"
echo "D0.5 — pre-migration row count baseline (compare after restore)"
echo "============================================================"
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "
SELECT
  (SELECT count(*) FROM tenants)             AS tenants,
  (SELECT count(*) FROM users)               AS users,
  (SELECT count(*) FROM api_keys)            AS api_keys,
  (SELECT count(*) FROM products)            AS products,
  (SELECT count(*) FROM knowledge_documents) AS kb_docs,
  (SELECT count(*) FROM knowledge_chunks)    AS kb_chunks,
  (SELECT count(*) FROM leads)               AS leads,
  (SELECT count(*) FROM lead_signals)        AS lead_signals,
  (SELECT count(*) FROM conversations)       AS conversations,
  (SELECT count(*) FROM chat_messages)       AS chat_messages,
  (SELECT count(*) FROM tenant_usage)        AS tenant_usage,
  (SELECT count(*) FROM refresh_tokens)      AS refresh_tokens;
"

echo
echo "============================================================"
echo "D0.5b — encrypted-secret canary (MUST be ENCRYPTED for migration)"
echo "============================================================"
# WooCommerce consumerSecret is AES-GCM-encrypted with ENCRYPTION_KEY.
# Cleartext (cs_*) means encryption never ran — would silently work
# pre-migration but break on the target VPS where ENCRYPTION_KEY
# differs from whatever (if any) was used to write the cleartext.
# An 'ENCRYPTED (ok)' result confirms the key-preservation strategy
# will roundtrip successfully on the target.
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "
SELECT
  slug,
  CASE
    WHEN config->'woocommerce'->>'consumerSecret' LIKE 'cs_%' THEN 'CLEARTEXT (bug)'
    WHEN length(config->'woocommerce'->>'consumerSecret') BETWEEN 70 AND 100 THEN 'ENCRYPTED (ok)'
    ELSE 'UNKNOWN'
  END AS secret_state,
  length(config->'woocommerce'->>'consumerSecret') AS secret_len
FROM tenants WHERE config->'woocommerce' IS NOT NULL;
"

echo
echo "============================================================"
echo "D0.6 — Docker volume + disk readiness"
echo "============================================================"
docker volume ls | grep chatforge
echo "--- pgdata size on host ---"
docker volume inspect chatforge_pgdata --format '{{ .Mountpoint }}' 2>/dev/null \
  | xargs -I{} du -sh {} 2>/dev/null
echo "--- system disk free ---"
df -h / | tail -1
echo "--- estimated dump size (compressed) ---"
ls -lh /var/backups/chatforge/*.sql.gz 2>/dev/null | tail -1 \
  | awk '{print "  ~" $5 "  (target VPS needs >= 100MB free to transfer + restore)"}'

echo
echo "============================================================"
echo "D0.7 — recent traffic (pick a quiet window for cutover)"
echo "============================================================"
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -c "
SELECT
  count(*) FILTER (WHERE started_at >= NOW() - INTERVAL '15 minutes') AS last_15min,
  count(*) FILTER (WHERE started_at >= NOW() - INTERVAL '1 hour')     AS last_hour,
  count(*) FILTER (WHERE started_at >= NOW() - INTERVAL '24 hours')   AS last_24h
FROM conversations
WHERE tenant_id='${TENANT_ID}';
"
echo "--- last activity (most recent chat_message) ---"
docker exec chatforge-postgres-1 psql -U chatforge -d chatforge -Atc "
SELECT max(created_at) FROM chat_messages
WHERE conversation_id IN (
  SELECT id FROM conversations WHERE tenant_id='${TENANT_ID}'
);
"

echo
echo "============================================================"
echo "D0 BASELINE CAPTURED — save this output before touching anything"
echo "============================================================"
