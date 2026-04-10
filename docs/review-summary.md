# Architecture Review Summary

**Date:** 2026-04-10
**Reviewers:** Security, Performance, Code Quality, Documentation
**Scope:** Full codebase — packages/core, packages/server, packages/widget, packages/dashboard

---

## Overview

| Severity | Security | Performance | Code Quality | Documentation | Total |
|----------|----------|-------------|--------------|---------------|-------|
| Critical | 5 | 5 | 6 | 3 | **19** |
| High | 8 | 7 | 10 | 6 | **31** |
| Medium | 11 | 7 | 10 | 8 | **36** |
| Low | 7 | 7 | 8 | 7 | **29** |

---

## P0 — Fix Before Production (Critical Security + Data Integrity)

These issues expose tenant data, allow unauthorized access, or silently corrupt data.

### 1. Cross-tenant data exposure via Tenant CRUD endpoints
- **[Security C-02]** `GET/PUT/DELETE /api/tenants/:id` accepts arbitrary tenant IDs with no ownership check. Any admin can read any tenant's WooCommerce credentials from the `settings` JSON. `list()` returns all tenants unfiltered.
- **File:** `packages/server/src/modules/tenant/tenant.controller.ts`
- **Fix:** Compare `req.user.tenantId` against requested resource ID; scope `list()` to caller's tenant.

### 2. Lateral movement via integration sync endpoint
- **[Security C-03]** `POST /api/integration/sync` reads `tenantId` from `req.body`, letting a `pk_` key holder trigger syncs for other tenants using their WooCommerce credentials. `/api/integration/jobs` leaks full job data (including credentials) without auth.
- **File:** `packages/server/src/modules/integration/integration.controller.ts:11`
- **Fix:** Ignore `req.body.tenantId`; always use `res.locals.tenantId`. Add `requireAuth` + `requireAdminOrAbove`. Remove duplicate router mount.

### 3. Unauthenticated analytics endpoint
- **[Security C-01, Quality C1]** `POST /api/analytics/events` has no `resolveTenant` or `requireAuth`. `GET /api/analytics` uses `req.user!` without auth middleware, causing runtime crashes.
- **File:** `packages/server/src/modules/analytics/analytics.router.ts`
- **Fix:** Add `resolveTenant` to POST, `requireAuth` + `requireAdminOrAbove` to GET.

### 4. SSRF via tenant-controlled URLs (webhooks, WooCommerce, Shiprocket)
- **[Security C-04, C-05]** Lead webhook URL, WooCommerce base URL, and Shiprocket base URL all come from tenant config with no scheme/host validation. Attackers can point them at `http://169.254.169.254/` (AWS IMDS) or internal services.
- **Files:** `lead.service.ts:91`, `woocommerce.adapter.ts:127`, `shiprocket.adapter.ts`
- **Fix:** Validate all outbound URLs: HTTPS-only scheme, block RFC-1918/loopback IPs.

### 5. Rate limiting trivially bypassed
- **[Security H-04]** Rate limit key uses attacker-controlled `req.body.visitorId`. Rotating `visitorId` per request bypasses all limits.
- **File:** `packages/server/src/middleware/rate-limit.ts:12`
- **Fix:** Base rate limit key on `req.ip`, not caller-supplied `visitorId`.

### 6. Publishable key grants secret-level access
- **[Security M-04]** `pk_` keys (embedded in public HTML) can call `POST /api/knowledge/documents`, injecting arbitrary content into the RAG vector store. `keyType` is set in `res.locals` but never enforced.
- **File:** `packages/server/src/app.ts:39`
- **Fix:** Create `requireSecretKey` middleware; apply to knowledge ingestion, integration sync, conversation listing.

### 7. Widget config update accepts arbitrary JSON
- **[Security H-05, Quality C4]** `PUT /api/admin/widget-config` passes `req.body` raw — no Zod validation. `WidgetConfigSchema` exists but is unused. Enables injection of `webhookUrl` (SSRF entry point) and arbitrary nested objects.
- **File:** `packages/server/src/modules/admin/admin.controller.ts:52`
- **Fix:** Apply `WidgetConfigSchema.parse(req.body)`.

### 8. Error handler leaks internal details + never logs
- **[Security H-07, Quality C3]** Raw `err.message` sent to clients in all environments (Prisma errors include table/column names). Errors are never logged server-side.
- **File:** `packages/server/src/middleware/error-handler.ts`
- **Fix:** Map 500s to generic message in production; add `req.log.error()` for all 500s.

---

## P1 — High Priority (Security Hardening + Critical Performance)

### 9. Missing HNSW vector index — full table scan on every chat
- **[Performance #3]** No index on `knowledge_chunks.embedding`. Every chat message does a sequential scan of all vectors. At 10K chunks: 200-500ms. At 100K: unusable.
- **Fix:** `CREATE INDEX ... USING hnsw (embedding vector_cosine_ops) WITH (m=16, ef_construction=64);`

### 10. N+1 in knowledge ingest — one INSERT per chunk
- **[Performance #2]** 500 products x 5 chunks = 2,500 individual INSERT statements during sync.
- **File:** `packages/server/src/modules/knowledge/knowledge.service.ts:61`
- **Fix:** Batch upsert in groups of 50-100 rows per INSERT.

### 11. N+1 in WooCommerce sync — one HTTP call per variable product
- **[Performance #1]** Each variable product triggers a separate `/variations` API call. 200 variable products = 200 sequential HTTP requests (~40s at rate limit).
- **File:** `packages/server/src/modules/integration/woocommerce.adapter.ts:212`
- **Fix:** Concurrent fetching with `p-limit(5)`.

### 12. `parseEnv()` runs Zod parse on every request
- **[Performance #4, Security M-11]** Full `EnvSchema.parse(process.env)` on every auth check and rate limit check.
- **File:** `packages/server/src/config/env.ts`
- **Fix:** Cache result after first parse (one-line fix).

### 13. Refresh tokens stored in plaintext
- **[Security H-01]** Database compromise = full session takeover for all users.
- **File:** `packages/server/src/modules/auth/auth.service.ts:154`
- **Fix:** Store SHA-256 hash; compare hashes on lookup.

### 14. WooCommerce credentials in URL query params + BullMQ job data
- **[Security H-08, Quality M6]** `authMethod=query` puts consumer key/secret in URLs (logged by proxies/pino). Job data in Redis contains plaintext credentials visible via admin API.
- **Fix:** Always use Basic auth header. Don't store credentials in job data; look up from DB in worker.

### 15. Analytics aggregation silently produces zero data
- **[Quality C2]** Scheduler passes `date: ''`. Worker constructs `Invalid Date`, queries return nothing, upserts zero-value rows silently.
- **File:** `packages/server/src/modules/analytics/analytics.worker.ts:219`
- **Fix:** Compute yesterday's date at execution time inside the worker.

### 16. Missing database indexes for common query patterns
- **[Performance #6, #7, #8]** Missing composite indexes:
  - `conversations(tenantId, startedAt)` — hits every analytics/dashboard query
  - `chat_messages(conversationId, role, createdAt)` — used by `countFailedAttempts` on every chat
  - `analytics_events(tenantId, createdAt)` — used by every analytics query
- **Fix:** Add `@@index` directives in Prisma schema; run migration.

---

## P2 — Medium Priority (Performance + Code Quality + Hardening)

### Security Hardening
17. **JWT access token default is 7 days** — change to 15 minutes [Security M-01]
18. **Legacy `cf_` key lookup is plaintext** — migrate to hash-based or remove fallback [Security M-02]
19. **Rate limiter INCR+EXPIRE non-atomic** — use Lua script [Security M-05]
20. **`visitorId` has no max length** — add `.max(128)` [Security M-06]
21. **`days` query param unbounded** — clamp to 1-365 [Security M-07]
22. **`deleteByDocument` has no tenant_id in SQL** — add AND clause [Security M-08]
23. **Markdown href not re-escaped** — escape `"` in href values [Security M-09]
24. **Product card URLs not validated** — check for `https?://` before `.href` assignment [Security M-10]

### Performance
25. **Tenant config not cached in Redis** — 2 DB queries per chat message [Performance #11]
26. **Rate limiter: 3 Redis calls per request** — consolidate to 1 Lua script [Performance #12]
27. **`sendMessageStream` sequential DB calls** — parallelize steps 3+4 with step 2 [Performance #13]
28. **Analytics loads all rows into memory** — use SQL aggregation instead [Performance #16, #17]
29. **`getPopularQuestions` loads 500 messages** — read from pre-aggregated `analytics_daily` [Performance #9]
30. **Usage flush: sequential Redis+DB per tenant** — pipeline Redis, parallelize DB [Performance #5]
31. **Dashboard bundle: 746KB, no code splitting** — add `manualChunks` in Vite config [Performance #22]

### Code Quality
32. **Create shared `AppError` class** — replace 14+ ad-hoc `(error as Error).statusCode` patterns [Quality H1]
33. **Delete dead code** — `jobs/` directory stubs, `llm-client.ts`/`embedding-client.ts` shims [Quality H2, H3]
34. **Wire unused Zod schemas** — `TriggerSyncSchema`, `RevokeApiKeySchema`, etc. [Quality H4, C5, C6]
35. **Extract duplicate logic** — stop-words, keyword extraction, API key resolution (3 files) [Quality H6, H7, M10]
36. **Widget controller bypasses service layer** — extract `WidgetService` [Quality M7]
37. **Replace `req.user!` non-null assertions** — create `getAuthUser()` helper [Quality M1]
38. **Replace `res.locals as string` casts** — create `getTenantId()` helper [Quality M2]

---

## P3 — Should Do (Testing + Documentation + Ops)

### Testing Gaps
39. **Zero controller tests** — 0/10 controllers tested; chat SSE streaming path untested [Quality H8]
40. **Zero middleware tests** — auth, tenant-resolver, rate-limit, error-handler untested [Quality H9]
41. **No TenantService tests** — CRUD + API key generation untested [Quality H10]

### Documentation
42. **No README.md anywhere** — root or package-level [Docs CG-1]
43. **No .env.example** — 18 env vars undocumented [Docs CG-2]
44. **No API docs** — no OpenAPI/Swagger spec for 35+ endpoints [Docs CG-3]
45. **CLAUDE.md env vars section** — lists 5 of 18 vars; includes nonexistent `ENCRYPTION_KEY` [Docs HG-1, HG-2]
46. **CLAUDE.md commands** — 7 of 11 listed scripts don't exist [Docs HG-3]
47. **No JSDoc anywhere** — 0/10 routers, 0/10 controllers, 12/13 services, 0/12 core types [Docs HG-5, HG-6, MG-1-5]
48. **CLAUDE.md says React 18** — dashboard uses React 19 [Docs MG-6]

### Operations
49. **No graceful shutdown** — `closeAllQueues()` exists but is never called on SIGTERM [Performance #23]
50. **No SSE heartbeat** — proxies may drop idle connections before first LLM token [Performance #25]
51. **No Prisma connection pool config** — defaults may be insufficient under load [Performance #24]
52. **Widget dark mode listener leaks on destroy()** — memory leak in SPAs [Performance #18]

---

## Quick Wins (< 30 minutes each)

| # | Item | Impact |
|---|------|--------|
| 1 | Cache `parseEnv()` result | Removes Zod parse from every request |
| 2 | Add `requireAuth` to analytics router | Fixes unauthenticated endpoint + runtime crash |
| 3 | Ignore `req.body.tenantId` in integration controller | Closes cross-tenant sync attack |
| 4 | Add ownership check to tenant controller | Closes cross-tenant read/write |
| 5 | Change rate limit key to `req.ip` | Fixes rate limit bypass |
| 6 | Add `.max(128)` to `visitorId` schema | Prevents oversized Redis keys + DB values |
| 7 | Clamp `days` param to 1-365 | Prevents resource exhaustion |
| 8 | Delete `packages/server/src/jobs/` | Removes confusing dead code |
| 9 | Delete `llm-client.ts` + `embedding-client.ts` | Removes dead shim files |
| 10 | Compute yesterday's date in analytics worker | Fixes silent zero-data aggregation |
| 11 | Create `.env.example` from EnvSchema | Developer onboarding |
| 12 | Add HNSW index migration | Fixes O(n) vector search |

---

## Positive Findings (Across All Reviews)

- **Tenant isolation is comprehensive** — nearly all queries correctly scope by `tenantId`
- **API key design is security-aware** — SHA-256 hashing, key rotation, revocation, prefix conventions
- **Adapter patterns well-implemented** — LLM and platform adapters are clean extension points
- **Zod validation on API inputs** — strong runtime type safety at boundaries
- **Parameterized queries throughout** — no SQL injection vectors found
- **Widget is well-engineered** — Shadow DOM, 9.5KB gzipped, no framework dependency, XSS protection
- **Product sync uses content hashing** — only re-embeds changed products
- **Parallel RAG + product search** — `Promise.all` in chat hot path
- **bcrypt with 12 rounds** — appropriate password hashing
- **Refresh token rotation** — old tokens deleted on use
- **162+ server tests** — strong coverage of core business logic
- **Consistent module structure** — router -> controller -> service -> Prisma pattern everywhere
- **Named exports enforced** — no default exports in source code

---

## Detailed Reports

- [Security Review](review-security.md)
- [Performance Audit](review-performance.md)
- [Code Quality Review](review-code-quality.md)
- [Documentation Review](review-documentation.md)
