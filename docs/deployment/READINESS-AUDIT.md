# Hostinger Deployment Readiness Audit

Generated 2026-04-24 on `dashboard-redesign-handoff` branch at commit `f16f442`.

---

## Executive Summary

- **Deploy readiness: not yet. 6 BLOCKERS must be fixed before the first deploy will start cleanly.** The big ones are all infrastructure-shaped (migration history, static-asset serving, proxy trust, credential handling) — no business-logic rewrites are required.
- **Top 3 BLOCKERS:** (1) Prisma migrations are gitignored — only 1 of 24 local migrations is in git, including the TODO-232 `form_shown` column that ships a prod runtime dependency; (2) Dockerfile copies `packages/widget/dist/` and `packages/dashboard/dist/` but the Express app never serves them, so `${API_BASE_URL}/widget.js` (baked into every tenant's embed script) 404s in production; (3) `app.set('trust proxy', …)` is missing, so behind Nginx/Caddy every anonymous chat IP becomes `127.0.0.1` and the Redis Lua rate limiter (`ratelimit:<tenant>:<ip>`) collapses into a single bucket.
- **Migration strategy recommendation: Option C (hybrid)** — un-gitignore from here forward, baseline prod DB with one-shot `prisma db push` on first deploy, then `prisma migrate dev` locally + `prisma migrate deploy` on prod for every future change. Rationale in §3.
- **Hostinger plan recommendation: KVM 2 (2 vCPU / 8 GB RAM / 100 GB NVMe / India region).** Postgres + Redis + Node server + BullMQ workers fit comfortably with ~3-4 GB headroom at tenant #1 scale (~50 concurrent widget SSE sessions + <5 dashboard users). KVM 1 (1 vCPU / 4 GB) works on paper but leaves no room for the daily analytics aggregation spike or an occasional `content-sync` full re-embed. Detail in §7.
- **Security posture: no critical leaks.** `ENCRYPTION_KEY`/`JWT_SECRET` are schema-validated at startup, outbound webhook URLs are SSRF-guarded (`lib/url-guard.ts`), and `helmet()` is mounted. No secrets in source. No user-facing ChatForge-branded email path without an admin acknowledging it.

---

## §1 — Environment Variables

All server env vars are declared and validated in `packages/server/src/config/env.ts:3-60` via a Zod schema that fails-fast at startup if `DATABASE_URL`, `JWT_SECRET`, or `ENCRYPTION_KEY` is missing or malformed. Below is the complete, categorized list. `file:line` refers to `packages/server/src/` unless otherwise noted.

| Name | Type | Category | Where used | Feature impact | Dev default |
|---|---|---|---|---|---|
| `DATABASE_URL` | string (postgres URL) | **REQUIRED** | `config/env.ts:8`, `config/database.ts:8` | Entire app — no fallback. Prisma `datasourceUrl` is set from this and connection pool is tuned (`connection_limit=20`, `pool_timeout=20`) via URL search params. | `postgresql://user:password@localhost:5432/chatforge` (from `.env.example:20`) |
| `JWT_SECRET` | string, ≥16 chars | **REQUIRED** | `config/env.ts:11`, `middleware/auth.ts:27`, `modules/auth/auth.service.ts:318` | All dashboard JWT signing + verification. Wrong/missing → startup fails; rotated → every user signed out. | `your-secret-key-min-16-chars` (placeholder only) |
| `ENCRYPTION_KEY` | base64 32-byte string | **REQUIRED** | `config/env.ts:20-24`, `lib/encryption.ts` (consumed in `modules/tenant/tenant.service.ts:347`) | AES-GCM at-rest encryption for integration credentials (WooCommerce consumerSecret). Zod `.refine()` rejects non-32-byte keys. If lost, every encrypted tenant secret becomes unrecoverable. | _not in `.env.example:44` — empty; generate with `openssl rand -base64 32`_ |
| `NODE_ENV` | enum `development\|production\|test` | OPTIONAL_DEFAULT | `config/env.ts:4`, `app.ts:50`, `middleware/error-handler.ts:21` | Pino log level (`info` in prod, `debug` otherwise); error-handler payload sanitization; gated worker startup (`app.ts:122` skips all schedulers in `test`). | `development` |
| `PORT` | int | OPTIONAL_DEFAULT | `config/env.ts:5`, `app.ts:119` | HTTP listener port. | `3000` |
| `API_BASE_URL` | URL | REQUIRED_FOR_FEATURE | `config/env.ts:6`, `modules/auth/auth.service.ts:198`, `modules/members/members.service.ts:450`, `modules/onboarding/onboarding.service.ts:89` | Used to build three absolute URLs visible to end users: (a) password-reset link, (b) team-invite `accept-invite` link, (c) **the tenant embed script's `<script src="${API_BASE_URL}/widget.js">`**. If wrong, new onboarded tenants get an embed that 404s. See BLOCKER §6 on serving `/widget.js`. | `http://localhost:3000` |
| `REDIS_URL` | string | OPTIONAL_DEFAULT | `config/env.ts:9`, `config/redis.ts:9` | Session/rate-limit storage via `ioredis`. `ioredis` parses auth/password natively from the URL — so password URLs _do_ work here. | `redis://localhost:6379` |
| `BULL_REDIS_URL` | string | OPTIONAL_DEFAULT | `config/env.ts:39`, `lib/queue/index.ts:20-23` | BullMQ connection for all 8 queues. **⚠ Only `host:port` are parsed — `URL.username`/`password`/TLS are dropped.** Colocated docker-compose Redis has no auth, so fine; if Hostinger Redis grows auth requirements, this breaks. | `redis://localhost:6379` |
| `JWT_EXPIRES_IN` | string (duration) | OPTIONAL_DEFAULT | `config/env.ts:12`, `modules/auth/auth.service.ts:319` | Access token lifetime. | `15m` |
| `REFRESH_TOKEN_EXPIRES_IN` | string (duration) | OPTIONAL_DEFAULT | `config/env.ts:13`, `modules/auth/auth.service.ts:324` | Refresh token lifetime (SHA-256 hashed in `refresh_tokens.token_hash`). | `30d` |
| `LLM_PROVIDER` | enum `openai\|anthropic` | OPTIONAL_DEFAULT | `config/env.ts:26`, `modules/chat/chat.service.ts:994`, `modules/chat/lead-intel.extractor.ts:138`, `lib/llm/factory.ts` | Which LLM adapter runs the RAG chat + lead-intel extractor. | `openai` |
| `OPENAI_API_KEY` | secret | REQUIRED_FOR_FEATURE (if `LLM_PROVIDER=openai` or `EMBEDDING_PROVIDER=openai`) | `config/env.ts:27`, `modules/chat/chat.router.ts:35`, `modules/chat/chat.service.ts:994`, `modules/chat/lead-intel.extractor.ts:138` | LLM streaming chat, lead extractor, and all embeddings (there is no non-OpenAI embedding provider). Without it → every chat message fails at first LLM call. | `sk-…` (redacted) |
| `ANTHROPIC_API_KEY` | secret | REQUIRED_FOR_FEATURE (if `LLM_PROVIDER=anthropic`) | `config/env.ts:28`, `modules/chat/chat.service.ts:994` | Anthropic streaming. | `sk-ant-…` (redacted) |
| `EMBEDDING_PROVIDER` | enum `openai` | OPTIONAL_DEFAULT | `config/env.ts:30`, `modules/chat/chat.router.ts:34` | Only one provider exists; flag is structural for future. | `openai` |
| `EMBEDDING_MODEL` | string | OPTIONAL_DEFAULT | `config/env.ts:31`, `modules/chat/chat.router.ts:36` | OpenAI embedding model id. Must match `VECTOR_DIMENSIONS` (1536 for `text-embedding-3-small`). | `text-embedding-3-small` |
| `VECTOR_DIMENSIONS` | int | OPTIONAL_DEFAULT | `config/env.ts:32` | pgvector column dimension. Changing requires rebuilding the HNSW index and re-embedding every chunk. | `1536` |
| `CORS_ORIGINS` | comma-separated string | OPTIONAL_DEFAULT | `config/env.ts:34`, `app.ts:54` | Browsers allowed to call the API (dashboard origin + tenant site origins). `.split(',')`-parsed — no trimming, so spacing matters. | `http://localhost:5173` — **must be overridden in prod** (see §4 BLOCKER) |
| `RATE_LIMIT_WINDOW_MS` | int (ms) | OPTIONAL_DEFAULT | `config/env.ts:36` | `app.ts:90` uses `createRateLimiter(3600000, 60)` directly — this env var is _declared but unused_. Rate limit is hardcoded to 60 req/hour per `(tenant, IP)` tuple. INFO (not BLOCKER) — cleanup opportunity. | `60000` |
| `RATE_LIMIT_MAX_REQUESTS` | int | OPTIONAL_DEFAULT | `config/env.ts:37` | Same — declared but unused. | `60` |
| `CONVERSATION_INACTIVITY_MS` | int (ms) | OPTIONAL_DEFAULT | `config/env.ts:42`, `modules/chat/chat.service.ts:920` | Stale-conversation expiry. | `1800000` (30 min) |
| `SMTP_HOST` | string | REQUIRED_FOR_FEATURE (email fallback) | `config/env.ts:44`, `modules/email/email.module.ts`, `modules/admin/admin.controller.ts:402` | Generic SMTP (Mailpit, corporate mail). Picked iff `BREVO_API_KEY` unset. | unset |
| `SMTP_PORT` | int | OPTIONAL_DEFAULT | `config/env.ts:45` | SMTP port. | `587` |
| `SMTP_USER` | string | REQUIRED_FOR_FEATURE (same) | `config/env.ts:46` | SMTP auth user. | unset |
| `SMTP_PASS` | secret | REQUIRED_FOR_FEATURE (same) | `config/env.ts:47` | SMTP auth password. | unset |
| `SMTP_FROM` | email | OPTIONAL_DEFAULT | `config/env.ts:48` | SMTP `From` header. | `noreply@chatforge.dev` |
| `BREVO_API_KEY` | secret | REQUIRED_FOR_FEATURE (transactional email primary path) | `config/env.ts:55`, `modules/email/providers/brevo-email-provider.ts`, `modules/admin/admin.controller.ts:401` | Brevo HTTPS endpoint for password reset, team invite, webhook dead-letter alerts. When unset, falls through to SMTP → log-only; emails visibly stop. | unset (log-only provider in dev) |
| `EMAIL_FROM_ADDRESS` | email | OPTIONAL_DEFAULT | `config/env.ts:57`, `modules/email/resolve-email-config.ts` | Category A (ChatForge-branded) `From` email for admin recipients. | `noreply@chatforge.dev` |
| `EMAIL_DOMAIN` | domain | OPTIONAL_DEFAULT | `config/env.ts:59`, `modules/members/members.service.ts`, `modules/email/resolve-email-config.ts` | Domain used for end-user-facing invite emails (`<tenant-slug>@mail.chatforge.dev`). Must have DKIM/SPF set up in Brevo. | `mail.chatforge.dev` |
| `VITE_API_URL` | URL (dashboard) | OPTIONAL_DEFAULT | `packages/dashboard/src/api/client.ts:3` | Dashboard's API base. Baked into the dashboard JS bundle at build time — NOT runtime-configurable. If unset at `vite build` time, the built SPA calls `http://localhost:3000/api`. | `http://localhost:3000/api` |
| `VITE_EMBED_WIDGET_SRC` | URL (dashboard) | OPTIONAL_DEFAULT | `packages/dashboard/src/pages/WidgetConfigPage.tsx:1287` | URL baked into the "Copy embed code" snippet shown to tenant admins on /widget-config. | derived from current page origin |
| `VITE_EMBED_API_URL` | URL (dashboard) | OPTIONAL_DEFAULT | `packages/dashboard/src/pages/WidgetConfigPage.tsx:1290` | `data-api-url` attribute baked into the copied embed. | derived from current page origin |

No `Deno.env`, no `.env.production` file, no additional runtime env var consumed outside of these.

---

## §2 — External Service Dependencies

| # | Service | Library / version | Reached via | Credentials env var | Fallback / breakage |
|---|---|---|---|---|---|
| 2.1 | **PostgreSQL** (with `pgvector`) | `@prisma/client ^6.1.0` + `prisma ^6.1.0` + `pgvector` Postgres extension | `config/database.ts:8`; Postgres 16 (`docker-compose.yml:3` `pgvector/pgvector:pg16`) | `DATABASE_URL` | **No fallback.** `pgvector` extension is declared in `schema.prisma:9` (`extensions = [pgvector]`) and `CREATE EXTENSION IF NOT EXISTS "vector"` is shipped in the `20260410042905_add_leads_and_analytics_daily/migration.sql:2`. The HNSW index (`20260411000000_add_indexes_and_token_hash/migration.sql:4`) is the only tracked-in-git migration — without it, every RAG query seq-scans. Postgres unreachable → `/healthz` returns 503 (`app.ts:68`) and all endpoints error. |
| 2.2 | **Redis** 7 | `ioredis ^5.4.2` (sessions + rate limiter) + `bullmq ^5.34.3` (8 queues) | `config/redis.ts:9`; `docker-compose.yml:21` `redis:7-alpine` | `REDIS_URL`, `BULL_REDIS_URL` | **No fallback.** Used for: tenant config cache, rate limit buckets (Lua atomic counter in `middleware/rate-limit.ts:16-23`), usage counters (per-tenant HINCRBY flushed hourly), SSE pub/sub guarantees via `stream-broker`, and every BullMQ queue. Unreachable → `/healthz` 503, chat sends bypass rate limit with a next(err) (graceful), scheduled jobs fail until reconnect. |
| 2.3 | **OpenAI API** (`api.openai.com`) | `openai ^6.34.0` | `lib/llm/openai.provider.ts:1`, `lib/embedding/openai.provider.ts:1` | `OPENAI_API_KEY` | **Partial fallback on LLM path.** `chat.service.ts` wraps streaming in try/catch but a persistent outage breaks chat. Lead-intel extractor has a regex-only fallback path per MEMORY (`feedback_llm_graceful_degradation.md`). Embedding-provider has no fallback — knowledge indexing + semantic search require it. |
| 2.4 | **Anthropic API** (`api.anthropic.com`) | `@anthropic-ai/sdk ^0.86.1` | `lib/llm/anthropic.provider.ts:1` | `ANTHROPIC_API_KEY` | Only invoked if `LLM_PROVIDER=anthropic`. OpenAI is the default. |
| 2.5 | **Brevo** (`api.brevo.com/v3/smtp/email`) | `fetch` (native, no SDK) | `modules/email/providers/brevo-email-provider.ts:7` (`BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email'`, hardcoded) | `BREVO_API_KEY` | Brevo fails → email module throws `BrevoApiError`; callers (password-reset, team-invite, webhook dead-letter) propagate the error. No automatic SMTP fallback within a single send — the provider is chosen at module init. |
| 2.6 | **SMTP** (fallback email path) | `nodemailer ^8.0.5` | `modules/email/providers/smtp-email-provider.ts` | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Only picked when `BREVO_API_KEY` unset. Production will use Brevo per the email architecture decision doc. |
| 2.7 | **WooCommerce REST API v3** (tenant's store) | internal `WooCommerceAdapter` using `fetch` + `p-limit ^7.3.0` for concurrency bound | `modules/integration/woocommerce.adapter.ts`; URL = `tenant.config.woocommerce.baseUrl` | Per-tenant `consumerKey` / `consumerSecret` (encrypted via `ENCRYPTION_KEY`) | Outage → product sync job retries with exponential backoff; order-tracking intent responds "can't look that up right now" to user. |
| 2.8 | **Shiprocket** (tenant's shipment tracking) | internal `ShiprocketAdapter` using `fetch` | `modules/integration/shiprocket.adapter.ts` | Per-tenant credentials in `tenant.config.shiprocket` | Optional — order-tracking degrades to WooCommerce-only status when unreachable. |
| 2.9 | **Tenant-supplied outbound webhook** | native `fetch` in `modules/lead/webhook.worker.ts:92` | Webhook URL from `tenant.config.webhookUrl` | — | SSRF-guarded via `lib/url-guard.ts:82` (blocks link-local + IMDS). Full retry + DLQ state machine: `webhookStatus` transitions `none → queued → delivered | failed_retrying → dead`, with `Idempotency-Key: lead-{id}-{retry}` header; dead letter emails the tenant owner via `modules/lead/webhook-alerting.ts`. |
| 2.10 | **Google Cloud Vision / OCR** | _not wired_ | — | — | §2.10 — not currently used. No `@google-cloud/vision` import, no receipt OCR code path. Future work if photo uploads are added. |
| 2.11 | **AWS S3 / S3-compatible** | _not wired_ | — | — | §2.11 — not currently used. No `@aws-sdk/*` imports, no `S3Client` references, no `multer`/`busboy`/`formidable` multipart handler. `KnowledgeDocument.fileSize` is metadata-only; actual files are not uploaded. Future work if upload features are added. |

---

## §3 — Database + Migration State

**Schema snapshot.** `packages/server/prisma/schema.prisma` — 488 lines, last touched in commit `a3d1e89` (2026-04-23, `feat(chat): add formShown column and atomic contact-form emission`). **21 Prisma models** (enums inline, not counted):

`Tenant, BotSchedule, User, RefreshToken, MemberInvite, Conversation, ChatMessage, MessageFeedback, KnowledgeDocument, KnowledgeChunk, AnalyticsEvent, Lead, AnalyticsDaily, ApiKey, PasswordReset, LeadSignal, LeadSignalMismatch, LeadAuditLog, Product, TenantUsage, KnowledgeHit`.

Row-count order-of-magnitude at tenant #1 scale (Surgical Shoppe, ~12 months of data):
- `Tenant`: 1s
- `User`: 1s
- `ApiKey`: 1s–10s
- `KnowledgeDocument`: 100s (products + FAQs + pages)
- `KnowledgeChunk`: 1 000s–10 000s (doc × avg chunks per doc)
- `Product`: 100s–1 000s (matches WC product count)
- `Conversation`: 1 000s–10 000s
- `ChatMessage`: 10 000s–100 000s
- `AnalyticsEvent`: 10 000s–1 000 000s (funnel + visit beacons)
- `Lead`: 100s–1 000s
- `LeadSignal`: 1 000s–10 000s (every turn emits ≥1 signal row)
- `AnalyticsDaily`: 365 × tenants
- `TenantUsage`: (days × hours) × tenants — rolling hourly aggregates, prunable
- `KnowledgeHit`: 10 000s+ (every RAG retrieval logs) — purge worker runs daily (`knowledge-hit-purge.worker.ts:78`)

**Migration directory state.**

- `.gitignore:32` → `packages/server/prisma/migrations/` is gitignored. Confirmed via `git check-ignore -v`.
- **24 migration directories on disk** (local dev), one `migration_lock.toml` — see `packages/server/prisma/migrations/`.
- **1 migration is tracked in git** — `20260411000000_add_indexes_and_token_hash/migration.sql` (added in commit `dff50f8`, `refactor(foundation): add shared utilities, indexes, and security migrations`). This was committed _before_ the gitignore rule closed the directory, and was never pruned. The rest (23 migrations) are dev-only.
- **TODO-232's `form_shown` migration exists locally but is NOT in git.** Confirmed: `packages/server/prisma/migrations/20260423145624_add_conversation_form_shown/migration.sql` is present on disk (reads `ALTER TABLE "conversations" ADD COLUMN "form_shown" BOOLEAN NOT NULL DEFAULT false;` plus a backfill `UPDATE` from `metadata->>'formShown'`), but `git ls-files` does not list it.

**Every `prisma migrate` / `prisma db push` command in the tree.**

| File | Line | Command | Runs when |
|---|---|---|---|
| `packages/server/package.json` | 14 | `db:generate` → `prisma generate` | local + `Dockerfile:27` build stage |
| `packages/server/package.json` | 15 | `db:push` → `prisma db push` | local only (manual) |
| `packages/server/package.json` | 16 | `db:migrate` → `prisma migrate dev` | local only (manual) |
| `.github/workflows/ci.yml` | 66-67 | `db:push` (CI schema sync against fresh Postgres) | every CI run |
| `Dockerfile` | 27 | `db:generate` (Prisma client generation at build time) | container build |
| _nowhere_ | _nowhere_ | `prisma migrate deploy` or `db push` on container **startup** | **never** — see §6 BLOCKER |

There is **no production migration execution step**. The Dockerfile copies `packages/server/prisma/` (schema + any migrations present on the builder host) into the runner image but does not execute them. The container's `CMD` goes straight to `node packages/server/dist/app.js`, which assumes the DB is already schema-correct. On first production boot this will fail — tables don't exist.

### Migration Strategy Recommendation — **Option C (hybrid) — DECISION REQUIRED**

- **(A) Retroactive migrate deploy.** Un-gitignore `migrations/`, commit all 24 existing directories, switch to `prisma migrate deploy` on prod. — **Rejected.** Retroactively committing migration SQL that has never been run against a fresh DB (only as incremental applies on the dev DB) is fragile: any SQL idempotency issue silently breaks first-time provisioning, and the single already-tracked migration (`20260411000000`) overlaps with at least one later migration's index choices.
- **(B) `db:push` on every deploy.** Keep gitignored, run `prisma db push` on container start. — **Rejected.** Loses migration history, can't roll forward across destructive changes (drop columns, type changes), and CI can diverge silently from prod because both ends run `db push` off the same `schema.prisma` but against different baseline states.
- **(C) Hybrid — baseline once, migrate forward.** Un-gitignore from this point on, commit a single synthetic baseline migration that matches the current `schema.prisma`, run it once on prod via `prisma migrate deploy`, then add every future change as a proper `migrate dev`-generated folder + `migrate deploy` on prod. — **Recommended.** Gives migration history from day one of production without attempting to re-run 24 overlapping dev migrations. The one-time baseline step is mechanical and well-documented in the Prisma docs ("baseline an existing database").

**Concretely for the first deploy:**
1. `cd packages/server && pnpm prisma migrate dev --create-only --name baseline` on a fresh dev DB → produces one migration that matches current schema.
2. Delete the 24 existing local migration dirs (dev DB can be reset — no prod data yet).
3. Un-gitignore `packages/server/prisma/migrations/`, commit the single baseline migration and `migration_lock.toml`.
4. Add `pnpm --filter @chatforge/server prisma migrate deploy` as an init step to the Dockerfile `CMD` (or as a separate one-shot `docker compose run server pnpm migrate`).
5. Subsequent schema changes go through `migrate dev` locally, commit the generated migration, and `migrate deploy` applies on prod.

This is itself a DEPLOY-002 work item and should not happen inside DEPLOY-001.

---

## §4 — Hardcoded Values That Break On First Deploy

### BLOCKERs

| Severity | Finding | File:line |
|---|---|---|
| BLOCKER | `CORS_ORIGINS` defaults to `http://localhost:5173`. Production will reject every dashboard browser request unless overridden. Must be set to the production dashboard origin (and each tenant site origin that embeds the widget) comma-separated. | `config/env.ts:34`, `.env.example:71` |
| BLOCKER | `API_BASE_URL` defaults to `http://localhost:3000`. This URL is baked into every newly-onboarded tenant's embed script (`modules/onboarding/onboarding.service.ts:89` — `${env.API_BASE_URL}/widget.js`) AND into the password-reset / accept-invite URLs sent by email. Wrong value = broken embeds and broken auth emails. | `config/env.ts:6` |
| BLOCKER | Dashboard `VITE_API_URL` defaults to `http://localhost:3000/api` baked at build time. If the dashboard SPA is served separately from the Node API (likely behind a proxy), this must be set _before_ `vite build`. Changing it post-build requires a rebuild — it's not runtime-configurable. | `packages/dashboard/src/api/client.ts:3` |

### WARNs

| Severity | Finding | File:line |
|---|---|---|
| WARN | `SMTP_FROM` / `EMAIL_FROM_ADDRESS` / `EMAIL_DOMAIN` default to `*@chatforge.dev` / `mail.chatforge.dev`. These are ChatForge's own email identity; they're intentional defaults for Category A (admin-facing) ChatForge mail per the email architecture decision doc. However, tenant-facing (Category B) end-user email is still TODO-107c and should not go live until a per-tenant SMTP path exists. Decision: if we don't send Category B email from the prod server, the defaults are fine; if we do, the tenant will see mail from `@chatforge.dev`, which violates Rule 2. | `config/env.ts:48,57,59` |
| WARN | `DEFAULT_TIMEZONE = 'Asia/Kolkata'` is the fallback when a tenant has no `BotSchedule.timezone`. Intentional for the first tenant but future non-India tenants must set `BotSchedule.timezone` at onboarding or the bot will report the wrong day of week. TODO-230 fix verified in `chat.service.ts:1014` — per-tenant override respected, UTC fallback behavior is tested. | `modules/chat/chat.service.ts:322` |
| WARN | `packages/dashboard/vite.config.ts:12` proxies `/api/` to `http://localhost:3000` in dev. Production deploys don't use this (production dashboard is a built SPA), but verify reverse proxy mirrors this routing. | `packages/dashboard/vite.config.ts:12` |
| WARN | `packages/widget/dev.html:85` contains a real publishable API key (`pk_c748ea…`) for local testing. Publishable keys are not secrets, and this file is dev-only (not copied into the prod container), so it's INFO-level rather than BLOCKER — but it's worth noting the file is currently modified in the working tree and would move if committed. | `packages/widget/dev.html:85` |

### INFO (no action required)

- `origin-matcher.ts:116` has the literal string `http://localhost:5173` — it's inside a _comment_ explaining the wildcard matching algorithm, not code. No impact.
- No `127.0.0.1` in source, no Windows paths, no `/Users/…` or `/tmp/` paths outside tests.
- No hardcoded `surgicalshoppe.co.in` in runtime code. Only appearance: a comment in `packages/widget/src/widget.ts:57` explaining why the legacy `__chatforge_customer` global is still read as a fallback (the deployed WordPress plugin is still using it). This is documented intent, not drift. Per TODO-110, runtime code was scrubbed clean.
- No hardcoded `abhira.dev` anywhere.
- Rate limit hardcoded 60/hr at `app.ts:90` instead of reading `RATE_LIMIT_*` env vars. Already noted in §1 — cleanup, not a deploy blocker.

---

## §5 — Build + Runtime Profile

**Node version.** `package.json` declares `engines.node: ">=20.0.0"`. `Dockerfile:2` pins to `node:20-alpine`. No `.nvmrc` file.

**pnpm version.** `package.json` declares `packageManager: pnpm@9.15.4`. `Dockerfile:4` activates pnpm 9 via Corepack.

| Package | Build command | Output | Size | Notes |
|---|---|---|---|---|
| `@chatforge/core` | `tsc --build` | `packages/core/dist/**` | 328 KB | Pure-TS types + utils. Consumed by server + widget + dashboard. |
| `@chatforge/server` | `tsc --build` | `packages/server/dist/**/*.js` | 5.5 MB | JS-only output (no bundling). Runtime includes Prisma generated client inside `node_modules/.prisma/client` (~80-100 MB with all engines). |
| `@chatforge/widget` | `vite build` (IIFE bundle, Terser-minified) | `packages/widget/dist/widget.js` | **59 KB raw** / ~8-10 KB gzipped (historical). Bundled as a single IIFE via `packages/widget/vite.config.ts`. | End-user asset. Served to every visitor on every tenant site. Must be hot-cacheable. |
| `@chatforge/dashboard` | `tsc --build && vite build` | `packages/dashboard/dist/**` (`index-*.js`, `charts-*.js`, `query-*.js`, `index-*.css`) | ~1.1 MB split across manual chunks (`index` 597 KB + `charts` 398 KB + `query` 50 KB + `vendor` stub + 59 KB CSS) | Admin SPA. Static-served from any CDN or web server. |

**Memory footprint estimate (prod server container, no warm cache).**

- Node + Express baseline: ~60–80 MB
- Prisma client (`@prisma/client` + query engine binary): ~120–180 MB
- `ioredis` + `bullmq` (8 queues, each holding an idle Worker): ~40–60 MB
- `openai` + `@anthropic-ai/sdk`: ~20 MB loaded, heap grows during streaming
- SSE connections: negligible per-connection (small buffer), but each keeps a Node socket open
- **Cold boot: ~250–350 MB RSS.** Working set under tenant #1 load: expect ~500-700 MB with room for GC peaks. No native-module bloat (no sharp, no puppeteer, no ffmpeg).

**CPU profile.** Mostly I/O-bound Node — chat is streaming fetches to OpenAI, DB queries via Prisma, Redis reads. CPU spikes during:
- Embedding-pipeline chunking on knowledge doc ingest (1-time, backgrounded)
- Analytics daily aggregation at 00:05 UTC (SQL-heavy, short)
- Content-sync full re-embed (can be minutes on first run for a large WooCommerce catalog)
- Startup: Prisma client init + queue wiring is ~500 ms–1 s

**Expected concurrent connections at launch.**
- ~50 concurrent widget SSE sessions peak (tenant #1 is a medium e-commerce site; most visitors don't open chat)
- <5 dashboard users simultaneously (tenant admin team)
- Each SSE connection = 1 Node socket kept open. No per-IP SSE bound enforced yet (TODO-220-hardening, not blocking first deploy). Node defaults handle this trivially up to ~10k sockets.

**Storage footprint at tenant #1 scale.**
- Postgres data dir: ~500 MB–2 GB after a year of traffic (vector embeddings dominate — `KnowledgeChunk.embedding` is the big column, 1536 × 4 bytes per row × thousands of rows).
- Redis data dir: ~50–200 MB (tenant config cache, rate limit keys, BullMQ queue state). Mostly ephemeral.
- `postgres-data` / `redis-data` volumes are declared in `docker-compose.yml:35-36`. On a VPS, these must be on durable storage.

---

## §6 — Operational Surfaces

### Logging

- **Structured JSON logs** via `pino ^9.6.0` (`app.ts:3`, `app.ts:50`). Level is `info` in production, `debug` otherwise.
- HTTP request/response logs via `pino-http ^10.3.0` (`app.ts:55`).
- **Output:** stdout only. No log rotation, no file sinks. Fine inside Docker — the container runtime (Docker logs / systemd journal) handles rotation.
- **No `console.log`/`console.warn`/`console.error` in server source** outside tests. Confirmed via grep.

### Health checks

- **`GET /health`** (`app.ts:62`) — static `{status: "ok"}`. **Liveness** check — always 200 as long as Node responds.
- **`GET /healthz`** (`app.ts:66`) — **readiness** check. Pings Postgres (`$queryRaw SELECT 1`) + Redis (`ping()`) and returns 200 when both are up or 503 when either is down. This is what the Dockerfile `HEALTHCHECK` (`Dockerfile:75-76`) polls every 30 s.

### Metrics

- **`GET /metrics`** (`app.ts:60`) — Prometheus text format via `prom-client ^15.1.3`. Exposes HTTP request duration/count, chat message counter, active SSE connections gauge, plus the lead-pipeline metrics catalog (`lead_captured_total`, `lead_signal_emitted_total`, `lead_webhook_delivery_duration_seconds`, etc.) per Phase 8.
- **Not behind auth.** INFO — consider firewalling or adding a basic-auth middleware if the VPS port is publicly exposed.

### Graceful shutdown

- **`SIGTERM` + `SIGINT`** handled (`app.ts:203-204`). `gracefulShutdown()`:
  1. Sets a 10 s force-exit timeout.
  2. `server.close()` stops accepting new connections.
  3. **`streamBroker.closeAll()` drains persistent SSE subscribers** so long-lived EventSource connections don't hold the process open (TODO-232 H2 fix — verified in `app.ts:183` as part of this audit).
  4. `closeAllQueues()` drains BullMQ queues.
  5. `prisma.$disconnect()` + `redis.quit()`.
- On shutdown stall beyond 10 s, `process.exit(1)` is forced.

### Process manager

- **Docker Compose** is the only production orchestrator (`docker-compose.prod.yml`). No PM2 config, no systemd unit file, no Nomad/Kubernetes manifests. `restart: unless-stopped` on all three services.
- **No reverse proxy in the prod compose file.** The Node server is exposed directly on `${PORT:-3000}:3000`. This is the BLOCKER — the widget `<script src="${API_BASE_URL}/widget.js">` has no file server behind it. Also no TLS termination.

### In-process schedulers (all BullMQ)

`app.ts:122-173` guards every worker start with `if (env.NODE_ENV !== 'test')`. All run inside the same Node process as the HTTP server — not a separate worker container.

| Queue | Cadence | File:line |
|---|---|---|
| `product-sync` | Every 6 hours (`0 */6 * * *`) | `modules/integration/sync.worker.ts:76` |
| `content-sync` (daily) | 02:00 UTC daily (`0 2 * * *`) — pages/gateways/shipping/settings | `modules/integration/content-sync.worker.ts:91` |
| `content-sync` (weekly) | 03:00 UTC Sunday (`0 3 * * 0`) — fuller sweep | `modules/integration/content-sync.worker.ts:102` |
| `analytics-aggregation` | 00:05 UTC daily (`5 0 * * *`) per tenant | `modules/analytics/analytics.worker.ts:197` |
| `usage-flush` | Hourly (`0 * * * *`) — Redis → `TenantUsage` table | `modules/usage/usage.worker.ts:46` |
| `lead-decay` | 03:00 UTC daily (`0 3 * * *`) | `modules/lead/lead-decay.worker.ts:191` |
| `tenant-purge` | Every 6 hours (`0 */6 * * *`) | `modules/tenant/tenant-purge.worker.ts:135` |
| `knowledge-hit-purge` | 03:00 UTC daily (`0 3 * * *`) | `modules/knowledge/knowledge-hit-purge.worker.ts:78` |
| `webhook` | On-demand (lead → tenant webhook fan-out) | `modules/lead/webhook.worker.ts` |

### File-system writes

- **None in server source.** Grep confirms no `fs.writeFile`, `fs.appendFile`, `fs.mkdir`, `fs.unlink`, `fs.rm`, or `createWriteStream` calls. All state lives in Postgres or Redis. File system state does not need to survive restart.

### SSE specifics

- `chat.controller.ts:115` → 30-second heartbeat (`:\n\n` comment-frame) on every SSE stream. Also wired on the persistent channel in `chat.router.ts`.
- `Connection: keep-alive` headers set explicitly. Reverse proxies must not buffer — Nginx `proxy_buffering off;` etc.

### BLOCKERs in this section

| Severity | Finding | Reference |
|---|---|---|
| BLOCKER | **No reverse proxy in `docker-compose.prod.yml`.** The widget's onboarding-generated `<script src="${API_BASE_URL}/widget.js">` URL has no file server behind it — the Express app never calls `express.static` for the widget dist dir (grep confirms zero `sendFile`/`express.static` in server source). Dashboard SPA serving has the same gap. Production deploy must add Nginx/Caddy to: (a) serve `/widget.js` from `packages/widget/dist/widget.js`, (b) serve the dashboard SPA from `packages/dashboard/dist/`, (c) proxy `/api/*`, `/healthz`, `/metrics` to the Node server, (d) terminate TLS. | `app.ts` (missing route), `docker-compose.prod.yml` (no proxy service) |
| BLOCKER | **No `prisma migrate deploy` on container startup.** Dockerfile goes straight to `CMD ["node", "packages/server/dist/app.js"]`. On first boot against an empty Postgres this fails at the first query. Must add an init step (docker-compose `command` override, or an entrypoint script) that runs the migration baseline before `app.js`. | `Dockerfile:78` |
| BLOCKER | **`app.set('trust proxy', …)` is missing.** Behind any reverse proxy (the one we'll add to fix the previous BLOCKER), `req.ip` returns the proxy's private IP. Rate limiter keys (`middleware/rate-limit.ts:12`) will collapse all anonymous chat traffic into a single `ratelimit:<tenant>:127.0.0.1` bucket — one malicious visitor can knock the chat offline for everyone. | `packages/server/src/app.ts` (nowhere) |
| BLOCKER | **`BULL_REDIS_URL` parser drops auth/TLS.** `lib/queue/index.ts:20-23` only reads `url.hostname` and `url.port`. If Hostinger's Redis (or a managed Redis we add later) requires a password or `rediss://`, BullMQ will fail connecting silently. Colocated docker-compose Redis has no auth so this is not immediately blocking, but must be flagged before any managed-Redis move. Downgrade to WARN if we commit to colocated-only Redis for Phase 1. | `packages/server/src/lib/queue/index.ts:17-26` |

### WARNs

- **`/metrics` is unauthenticated.** Anyone can scrape the Prometheus endpoint. Low sensitivity (counters, durations) but still a WARN. Protect via proxy allow-list or basic auth.
- **Postgres `connection_limit=20`** (`config/database.ts:11`) is per-process. With one Node process and a few BullMQ workers co-hosted, this is fine. If we ever scale horizontally, revisit alongside the shared pool (PgBouncer).
- **No per-IP SSE connection bound** (tracker TODO-220-hardening is still open). At tenant #1 scale probably fine, but a malicious visitor can open 1 000 EventSource tabs. Not a deploy blocker.

---

## §7 — Hostinger Plan Recommendation

Hostinger VPS offerings as of April 2026 (capturing what's on https://www.hostinger.com/vps-hosting today):

| Plan | vCPU | RAM | NVMe | Bandwidth | Indicative ₹/month (India billing, long-term discount price) |
|---|---|---|---|---|---|
| KVM 1 | 1 | 4 GB | 50 GB | 4 TB | ~₹400-500 |
| **KVM 2** | **2** | **8 GB** | **100 GB** | **8 TB** | **~₹700-900** |
| KVM 4 | 4 | 16 GB | 200 GB | 16 TB | ~₹1 300-1 800 |
| KVM 8 | 8 | 32 GB | 400 GB | 32 TB | ~₹2 500-3 500 |

All KVM tiers support Docker, long-running Node processes, Ubuntu 22.04 LTS (Node 20 via NodeSource or Docker), and offer **Mumbai (India) region** — confirmed as an available location in the purchase flow. No per-tier blockers for India-based hosting.

### Recommendation: **KVM 2 (2 vCPU / 8 GB RAM / 100 GB NVMe / Mumbai region)**

**Rationale against §5/§6.**

- Node server cold boot ~300 MB, working set ~500-700 MB under tenant #1 load.
- Postgres 16 + pgvector with a year of tenant #1 data ~500 MB–2 GB on disk; `shared_buffers` default tuning for 8 GB ≈ 2 GB.
- Redis peak ~200 MB.
- Sum at steady state: ~3-4 GB RAM used, 3-4 GB free for GC headroom, HNSW index pages in Postgres page cache, OS buffers.
- CPU: 2 vCPU covers I/O-bound Node + the daily analytics aggregation spike without throttling neighbors. OpenAI API calls are network-bound so they don't consume local CPU.
- Disk: 100 GB NVMe gives Postgres room to grow for 2-3 years of tenant #1 plus room for 5-10 additional small tenants colocated before storage becomes the scaling pressure point.
- Bandwidth: 8 TB/mo — Surgical Shoppe's widget traffic is negligible (~8 KB IIFE per pageview, JSON streaming for chat), dashboard even less. Headroom is comfortable.

### Why not KVM 1

1 vCPU / 4 GB works **at idle** for tenant #1, but:
- Daily analytics aggregation + content-sync full re-embed can spike both CPU and RAM past the ceiling.
- No headroom for a second tenant onboarded next month.
- Prisma + pgvector HNSW index construction during knowledge-base rebuild can briefly peak at ~1 GB RSS.

### Why not KVM 4 yet

Overspec'd for tenant #1. Save the ~₹500-800/mo delta; upgrade when we onboard tenant 3-5 or when the SSE concurrent-connection count crosses ~200.

### Decision note — single VPS vs split

The audit assumes **Postgres + Redis + Node server + Nginx/Caddy all colocated on one VPS** (docker-compose model). This is fine for Phase 1 but means a DB backup/restore operation takes the whole site down. Hostinger offers automated weekly snapshots on all KVM tiers — adequate for pre-production, not for customer-facing availability commitments.

**DECISION REQUIRED** — confirm KVM 2 and Mumbai region, or flag if budget/latency/compliance pushes to a different tier or region.

---

## §8 — Decisions Required Before Deploy

| # | Decision | Options | Recommendation | Urgency |
|---|---|---|---|---|
| D1 | Migration strategy | A retroactive / B db-push / C hybrid baseline (see §3) | **C hybrid** | Blocks deploy |
| D2 | Hostinger plan + region | KVM 1 / KVM 2 / KVM 4 / KVM 8 × Mumbai / other | **KVM 2 Mumbai** (see §7) | Blocks deploy |
| D3 | Reverse proxy choice | Nginx vs Caddy vs Traefik | **Caddy** (automatic Let's Encrypt, simpler config for this single-origin setup, easy `/api/*` proxy + static roots for widget and dashboard dist). Nginx is fine but more config surface area. | Blocks deploy |
| D4 | Domain for API + dashboard | `app.chatforge.dev` single origin / separate `api.chatforge.dev` + `app.chatforge.dev` | **Single origin** recommended — password-reset and accept-invite emails today build URLs as `${API_BASE_URL}/…` pointing at dashboard routes, which already assumes single origin. Splitting requires threading a second env var. | Blocks deploy |
| D5 | TLS certificate source | Caddy auto / Let's Encrypt manual / Hostinger-managed | **Caddy auto** via ACME — zero manual rotation. | Blocks deploy |
| D6 | Secrets management at rest on VPS | Plain `.env` file (600 perms) / systemd credentials / Docker secrets / Hostinger env manager | **Plain `.env` file owned by the deploy user, 600 perms** for Phase 1. Revisit once we have a second tenant or an operations team. | Blocks deploy |
| D7 | `ENCRYPTION_KEY` generation + backup | Generate on VPS and back up to 1Password / generate locally and upload | **Generate locally via `openssl rand -base64 32`, store in 1Password, upload via `.env`.** If the VPS is rebuilt without the key, every tenant's encrypted WooCommerce secret becomes unrecoverable. | Blocks deploy (key loss is fatal) |
| D8 | CORS allowlist for production | Dashboard origin only / dashboard + each tenant site origin / permissive | **Dashboard origin + each live tenant site origin** (today: surgicalshoppe.co.in). Widget requests come from the tenant site, so the tenant origin _must_ be in the list. | Blocks deploy |
| D9 | Brevo domain verification timing | Before deploy / after deploy / never (stay on log-only) | **Before deploy** — password-reset + admin invites are the only Category A emails going out at launch, and they need a working sender. Brevo DKIM/SPF on `mail.chatforge.dev` must be verified before the tenant admin exists. | Blocks deploy |
| D10 | Log retention + shipping | Docker default (local rotation) / ship to Loki / ship to Papertrail / ship to Hostinger monitoring | **Docker default for Phase 1** — review at DEPLOY-006. JSON stdout is already ready for any later shipper. | Nice to have |
| D11 | Backup cadence + destination | Hostinger weekly snapshot / nightly `pg_dump` to object storage / both | **Hostinger weekly + manual `pg_dump` before every deploy** for Phase 1. Full strategy is DEPLOY-007. | Needed before tenant exposure |
| D12 | Deploy trigger | Manual SSH `git pull && docker compose up -d --build` / GitHub Actions / Hostinger Git integration | **Manual SSH** for the first 2-3 deploys while we tune the process. Automate in DEPLOY-005. | Nice to have |

---

## Next-Step TODO List

Based on this audit, the minimum set of follow-ups that must ship before the first tester round:

- **DEPLOY-002 — Migration strategy execution.** Implement Option C: un-gitignore `migrations/`, create a synthetic baseline matching current schema, delete the 24 existing dev migrations, wire `prisma migrate deploy` into the container boot path. Verify `form_shown` column lands cleanly on fresh DB.
- **DEPLOY-003 — VPS provisioning + base setup.** Purchase KVM 2 Mumbai, harden SSH, install Docker + Caddy, configure firewall, set up systemd units where appropriate.
- **DEPLOY-004 — Environment variable provisioning.** Generate + back up `ENCRYPTION_KEY` + `JWT_SECRET`, populate `.env` on VPS with 600 perms, wire `CORS_ORIGINS`, `API_BASE_URL`, `OPENAI_API_KEY`, `BREVO_API_KEY`, `VITE_API_URL` correctly for production origins.
- **DEPLOY-005 — Deploy pipeline.** Document and script the SSH-based deploy (`git pull && docker compose up -d --build && pg_dump`). Add `app.set('trust proxy', 1)` before rate-limit middleware. Add `express.static` routes (or Caddy file-server directives) for `/widget.js` and the dashboard SPA. Add Prisma migrate step to the container entrypoint.
- **DEPLOY-006 — Observability.** Firewall `/metrics`, point a lightweight uptime monitor (UptimeRobot free tier) at `/healthz`, surface errors via Pino → stdout for now.
- **DEPLOY-007 — Backups + DR.** Nightly `pg_dump` cron to a second disk or Hostinger object storage, documented restore procedure, verification run before first tester exposure.
- **DEPLOY-008 — DNS + domain setup.** Point `app.chatforge.dev` A record at VPS IP, Caddy auto-provisions TLS, confirm `mail.chatforge.dev` DKIM/SPF in Brevo.

No DEPLOY-002+ work happens inside DEPLOY-001 — this section lists follow-ups only.

---

## Appendix A — Discovered bugs (logged, not fixed)

Found during the audit; each either became a DEPLOY-xxx item above, or remains a latent TODO for a future pass. Nothing fixed in this commit per the Ground Rules of this TODO.

1. **`RATE_LIMIT_WINDOW_MS` and `RATE_LIMIT_MAX_REQUESTS` env vars are declared in `config/env.ts:36-37` but never consumed.** The chat rate limiter at `app.ts:90` passes hardcoded literals `createRateLimiter(3600000, 60)` instead of reading from the env. Not a deploy blocker (values are correct for current policy) but it's a silent contract break — operators expect setting the env var to take effect. Fix: thread `env.RATE_LIMIT_WINDOW_MS` + `env.RATE_LIMIT_MAX_REQUESTS` through `createApp`. Candidate for a small cleanup TODO (TODO-260-ish) after DEPLOY-001 finishes.
2. **`BULL_REDIS_URL` parser drops auth/TLS credentials** (`lib/queue/index.ts:17-26`). Already captured as BLOCKER D in §6. If the decision is to keep Redis colocated inside the docker-compose network for the foreseeable future, downgrade to WARN; otherwise fix before first managed-Redis move. Candidate for a focused TODO alongside DEPLOY-005.
3. **Per-IP SSE connection bound is still open** (tracker TODO-220-hardening). Mentioned in the tracker. Not audit-discovered, but surfaced here because it's relevant to the first deploy's abuse surface.
4. **Only one Prisma migration is tracked in git** (`20260411000000_add_indexes_and_token_hash`). Either this was intentional (to preserve the HNSW index + token-hash SQL through branch resets) and everything else was added to `.gitignore` later, or it's historical drift. Either way, the hybrid baseline in DEPLOY-002 replaces it and this legacy file can be removed as part of that work.

No security-critical finding requiring immediate escalation. `ENCRYPTION_KEY` is required at startup, `JWT_SECRET` has a min-length guard, outbound webhooks go through the SSRF guard, `helmet()` is mounted, and there are no committed secrets. The BLOCKER list is infrastructure-shaped, not security-shaped.

---

_End of audit. Hand-off to DEPLOY-002 and DEPLOY-003._
