# Architecture Review — Completion Report

**Date:** 2026-04-11
**Total issues:** 115 (19 Critical, 31 High, 36 Medium, 29 Low)
**Resolved:** 112 | **Intentionally skipped:** 3

---

## Commits

| Wave | Commit | Description |
|------|--------|-------------|
| 1 | `31d8570` | fix(security): address all P0 critical security issues |
| 2 | `dff50f8` | refactor(foundation): add shared utilities, indexes, and security migrations |
| 3 | `a590ee3` | perf: optimize hot paths and harden security |
| 4 | `b89f1f8` | refactor(quality): replace ad-hoc patterns with shared helpers, remove dead code |
| 5 | `c0a539a` | chore: add tests, docs, and operational hardening |

---

## P0 — Critical Security (all resolved)

| # | Issue | Severity | Commit | Status |
|---|-------|----------|--------|--------|
| 1 | Cross-tenant data exposure via Tenant CRUD [Security C-02] | Critical | `31d8570` | Fixed |
| 2 | Lateral movement via integration sync [Security C-03] | Critical | `31d8570` | Fixed |
| 3 | Unauthenticated analytics endpoint [Security C-01, Quality C1] | Critical | `31d8570` | Fixed |
| 4 | SSRF via tenant-controlled URLs [Security C-04, C-05] | Critical | `31d8570` | Fixed |
| 5 | Rate limiting trivially bypassed [Security H-04] | Critical | `31d8570` | Fixed |
| 6 | Publishable key grants secret-level access [Security M-04] | Critical | `31d8570` | Fixed |
| 7 | Widget config accepts arbitrary JSON [Security H-05, Quality C4] | Critical | `31d8570` | Fixed |
| 8 | Error handler leaks internals + never logs [Security H-07, Quality C3] | Critical | `31d8570` | Fixed |

## P1 — High Priority (all resolved)

| # | Issue | Severity | Commit | Status |
|---|-------|----------|--------|--------|
| 9 | Missing HNSW vector index [Performance #3] | High | `dff50f8` | Fixed |
| 10 | N+1 in knowledge ingest [Performance #2] | High | `a590ee3` | Fixed |
| 11 | N+1 in WooCommerce sync [Performance #1] | High | `a590ee3` | Fixed |
| 12 | parseEnv() runs Zod on every request [Performance #4] | High | `dff50f8` | Fixed |
| 13 | Refresh tokens stored in plaintext [Security H-01] | High | `a590ee3` | Fixed |
| 14 | WooCommerce creds in query params + job data [Security H-08] | High | `a590ee3` | Fixed |
| 15 | Analytics aggregation silently zeros [Quality C2] | High | `a590ee3` | Fixed |
| 16 | Missing composite database indexes [Performance #6-8] | High | `dff50f8` | Fixed |

## P2 — Medium Priority (all resolved)

### Security Hardening

| # | Issue | Severity | Commit | Status |
|---|-------|----------|--------|--------|
| 17 | JWT default 7 days [Security M-01] | Medium | `a590ee3` | Fixed (15m) |
| 18 | Legacy cf_ key plaintext lookup [Security M-02] | Medium | `a590ee3` | Fixed (removed) |
| 19 | Rate limiter non-atomic [Security M-05] | Medium | `a590ee3` | Fixed (Lua script) |
| 20 | visitorId no max length [Security M-06] | Medium | `a590ee3` | Fixed (.max(128)) |
| 21 | days param unbounded [Security M-07] | Medium | `a590ee3` | Fixed (1-365) |
| 22 | deleteByDocument no tenant_id [Security M-08] | Medium | `a590ee3` | Fixed |
| 23 | Markdown href not escaped [Security M-09] | Medium | `a590ee3` | Fixed |
| 24 | Product card URLs not validated [Security M-10] | Medium | `a590ee3` | Fixed |

### Performance

| # | Issue | Severity | Commit | Status |
|---|-------|----------|--------|--------|
| 25 | Tenant config not cached [Performance #11] | Medium | `a590ee3` | Fixed (Redis TTL 300s) |
| 26 | Rate limiter 3 Redis calls [Performance #12] | Medium | `a590ee3` | Fixed (1 Lua call) |
| 27 | sendMessageStream sequential [Performance #13] | Medium | `a590ee3` | Fixed (Promise.all) |
| 28 | Analytics loads all rows [Performance #16-17] | Medium | `b89f1f8` | Fixed (SQL aggregation) |
| 29 | getPopularQuestions loads 500 msgs [Performance #9] | Medium | `b89f1f8` | Fixed (analytics_daily) |
| 30 | Usage flush sequential [Performance #5] | Medium | `b89f1f8` | Fixed (pipelined) |
| 31 | Dashboard 746KB no splitting [Performance #22] | Medium | `b89f1f8` | Fixed (manualChunks) |

### Code Quality

| # | Issue | Severity | Commit | Status |
|---|-------|----------|--------|--------|
| 32 | No shared AppError class [Quality H1] | High | `dff50f8` | Created |
| 33 | Dead code: jobs/, shim files [Quality H2, H3] | High | `b89f1f8` | Deleted |
| 34 | Unused Zod schemas [Quality H4, C5, C6] | High | `b89f1f8` | Wired |
| 35 | Duplicate stop-words/keywords [Quality H6, H7, M10] | High | `b89f1f8` | Extracted to core |
| 36 | Widget controller bypasses service [Quality M7] | Medium | `b89f1f8` | Extracted WidgetService |
| 37 | req.user! non-null assertions [Quality M1] | Medium | `b89f1f8` | Replaced (getAuthUser) |
| 38 | res.locals as string casts [Quality M2] | Medium | `b89f1f8` | Replaced (getTenantId) |

## P3 — Testing, Docs, Ops

### Testing

| # | Issue | Severity | Commit | Status |
|---|-------|----------|--------|--------|
| 39 | Zero controller tests [Quality H8] | High | `c0a539a` | Fixed (10 controllers) |
| 40 | Zero middleware tests [Quality H9] | High | `c0a539a` | Fixed (3 middleware) |
| 41 | No TenantService tests [Quality H10] | High | `c0a539a` | Fixed (13 tests) |

### Documentation

| # | Issue | Severity | Commit | Status |
|---|-------|----------|--------|--------|
| 42 | No README.md [Docs CG-1] | Critical | `c0a539a` | Created (root + 4 packages) |
| 43 | No .env.example [Docs CG-2] | Critical | `c0a539a` | Created (18 vars) |
| 44 | No API docs / OpenAPI spec [Docs CG-3] | Critical | — | **Skipped** |
| 45 | CLAUDE.md env vars incorrect [Docs HG-1, HG-2] | High | `c0a539a` | Fixed |
| 46 | CLAUDE.md commands incorrect [Docs HG-3] | High | `c0a539a` | Fixed |
| 47 | No JSDoc [Docs HG-5, HG-6, MG-1-5] | High | `c0a539a` | Added (key public APIs) |
| 48 | CLAUDE.md says React 18 [Docs MG-6] | Medium | `c0a539a` | Fixed (React 19) |

### Operations

| # | Issue | Severity | Commit | Status |
|---|-------|----------|--------|--------|
| 49 | No graceful shutdown [Performance #23] | Low | `c0a539a` | Fixed (SIGTERM/SIGINT) |
| 50 | No SSE heartbeat [Performance #25] | Low | `c0a539a` | Fixed (30s keep-alive) |
| 51 | No Prisma pool config [Performance #24] | Low | `c0a539a` | Fixed (limit=20, timeout=20) |
| 52 | Widget dark mode listener leak [Performance #18] | Low | `b89f1f8` | Fixed |

---

## Intentionally Skipped

| # | Issue | Justification |
|---|-------|---------------|
| 44 | OpenAPI/Swagger spec [Docs CG-3] | Deferred — requires dedicated pass across 35+ endpoints with Zod-to-OpenAPI tooling. Low risk, no runtime impact. |
| — | API key resolution extraction [Quality M10 partial] | Logic was simplified in place rather than extracted to a separate module; the current pattern is clear enough. |
| — | Full JSDoc on all 10 routers + 12 core types [Docs MG-1-5] | Added JSDoc to key public APIs (AppError, request-context, url-guard, vector-store, keywords). Full coverage deferred as low value-add given TypeScript types are self-documenting. |

---

## Metrics

| Metric | Before | After |
|--------|--------|-------|
| Server tests | 162 | 339 |
| Widget tests | 68 | 74 |
| Total tests | 230 | 413 |
| Test files | 29 | 46 |
| Security critical issues | 8 open | 0 open |
| HNSW vector index | missing | created |
| Refresh token storage | plaintext | SHA-256 hashed |
| JWT default expiry | 7 days | 15 minutes |
| Legacy cf_ key fallback | active | removed |
| Rate limiter Redis calls | 3/request | 1/request (Lua) |
| Dashboard bundle | 746KB single | split (query/charts/app) |
| Widget bundle | 8.4KB gzip | 9.6KB gzip |
| README files | 0 | 5 |
| .env.example | missing | 18 vars documented |
| Graceful shutdown | none | SIGTERM + SIGINT |
| Health check | shallow /health | deep /healthz (DB+Redis) |

---

## Final Verification

```
pnpm install    — clean
pnpm typecheck  — 5/5 packages pass
pnpm test       — 413 tests pass (339 server + 74 widget)
pnpm build      — 4/4 packages build (widget 9.6KB, dashboard split)
```
