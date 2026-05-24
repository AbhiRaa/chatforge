# Test-prod HTTP runbook — Hostinger KVM 2

_IP-based, HTTP-only, no TLS. Meant to expose ChatForge to testers, not real traffic._

## What this gets you

- Dashboard:   `http://<VPS-IP>/`
- Tester page: `http://<VPS-IP>/dev.html` (widget embedded on a plain HTML page served from the same origin)
- Health:      `http://<VPS-IP>/healthz`

## Known HTTP-only caveats

- **Real tenant sites embedding the widget will get mixed-content blocked.** Surgical Shoppe is served over HTTPS; the widget script at `http://<VPS-IP>/widget.js` will be refused by the browser. The `/dev.html` page on the VPS origin is the only path testers use today.
- **No Let's Encrypt.** Caddy runs with `auto_https off`.
- **Category B (end-user) email path is effectively log-only.** `BREVO_API_KEY` is blank in the generated `.env`; password-reset + admin-invite mails land in `docker compose logs server`, not a real mailbox. Fine for testers.
- **Backups are Hostinger snapshots only.** No nightly `pg_dump` yet — see DEPLOY-007.

## Three-command VPS bootstrap

On a fresh Ubuntu 24.04 Hostinger KVM 2, logged in as root:

```sh
curl -fsSL https://raw.githubusercontent.com/<USER>/chatforge/dashboard-redesign-handoff/scripts/bootstrap-vps.sh -o bootstrap.sh
chmod +x bootstrap.sh
./bootstrap.sh
```

Replace `<USER>` with the GitHub account that owns the fork (e.g. `AbhiRaa`). The script will interactively prompt for:

- GitHub username, repo name, Personal Access Token (for the `git clone`)
- OpenAI API key (`sk-…`)
- Admin email + password for the first dashboard login (min 8 chars)

### What happens, in order

1. `apt update + upgrade`, installs `ca-certificates curl git ufw fail2ban openssl jq`.
2. Installs Docker via `get.docker.com` + `docker-compose-plugin`.
3. Configures `ufw` allowlist (22/tcp + 80/tcp only) and enables `fail2ban`. Guarded so re-running doesn't drop live SSH.
4. Prompts for secrets listed above.
5. Clones the repo to `/opt/chatforge`, checks out `dashboard-redesign-handoff`.
6. Generates `ENCRYPTION_KEY` (32-byte base64) and `JWT_SECRET` (48-byte base64) via `openssl rand -base64`. Writes `/opt/chatforge/.env` with mode 600. Prints both secrets — **copy them to a password manager before pressing ENTER**. If `ENCRYPTION_KEY` is lost, every tenant's encrypted WooCommerce secret becomes unrecoverable.
7. `docker compose -f docker-compose.prod.yml build + up -d`, waits for `/healthz` to respond, then runs `create-admin.js` inside the server container to seed the first owner user on the `surgicalshoppe` tenant.

### Idempotency

Safe to Ctrl-C and re-run. Re-runs:

- Skip Docker install if already present.
- Skip `ufw reset` if the firewall is already active (preserves live connections).
- Back up existing `/opt/chatforge/.env` to `.env.bak.<timestamp>` before overwriting.
- `git pull` the existing clone rather than re-cloning.
- `create-admin.js` is idempotent — upserts tenant by slug, skips user creation if one exists for `(email, tenantId)`.

## Operational commands

All commands assume `/opt/chatforge` cwd.

| Task | Command |
|---|---|
| Tail server logs | `docker compose -f docker-compose.prod.yml logs -f server` |
| Tail caddy logs | `docker compose -f docker-compose.prod.yml logs -f caddy` |
| Tail everything | `docker compose -f docker-compose.prod.yml logs -f` |
| Check health | `curl -s http://localhost/healthz` |
| Restart server | `docker compose -f docker-compose.prod.yml restart server` |
| Restart all | `docker compose -f docker-compose.prod.yml restart` |
| Redeploy after `git pull` | `./scripts/deploy.sh` |
| Down (stop everything) | `docker compose -f docker-compose.prod.yml down` |
| Nuke including volumes | `docker compose -f docker-compose.prod.yml down -v` (**deletes Postgres data**) |
| Running Prisma query | `docker compose -f docker-compose.prod.yml exec postgres psql -U chatforge -d chatforge` |
| Re-create admin user | `docker compose -f docker-compose.prod.yml exec -e ADMIN_EMAIL=… -e ADMIN_PASSWORD=… server node packages/server/dist/scripts/create-admin.js` |

## Troubleshooting

- **`/healthz` never responds.** Check `docker compose logs server` — most common causes are (a) wrong `OPENAI_API_KEY` format, (b) `.env` still has `<VPS-IP>` placeholders, (c) `ENCRYPTION_KEY` is not valid base64 32-byte. Fix `.env` and re-run `./scripts/deploy.sh`.
- **Widget returns 404 on `/widget.js`.** The server entrypoint failed to publish to `/srv/widget`. `docker compose logs server | grep entrypoint` — if `Publishing widget dist` isn't there, the build failed. Rebuild: `./scripts/deploy.sh`.
- **Rate limiter fires at 1 request per minute.** `app.set('trust proxy', 1)` probably got lost in a rebase or the reverse proxy isn't setting `X-Forwarded-For`. Check `packages/server/src/app.ts` has `app.set('trust proxy', 1)` at the top of `createApp()`.
- **Dashboard loads but API calls 404.** `VITE_API_URL` was wrong at build time. The dashboard bundle bakes this URL in — `docker compose build` again after fixing `.env`.

## Upgrade path

- **Real domain + TLS:** swap `auto_https off` out of `caddy/Caddyfile`, point a domain at the VPS, let Caddy auto-issue. Update `CORS_ORIGINS`, `API_BASE_URL`, `VITE_API_URL` in `.env` and rebuild.
- **Real email delivery:** set `BREVO_API_KEY` in `.env`, verify the sending domain in Brevo's dashboard, redeploy.
- **Second tenant:** dashboard onboarding flow (POST `/api/admin/onboard`) handles this — no bootstrap script changes needed.

## What this deploy is NOT

- Not production-grade — no backups, no observability beyond `/metrics`, no log shipping, no CI/CD.
- Not customer-facing — the widget can't embed on HTTPS tenant sites due to mixed content.
- Not a security posture we'd ship to a customer. SSH is root + password, not key-only. No WAF.

See DEPLOY-006 / DEPLOY-007 / DEPLOY-008 follow-ups for the path to production.
