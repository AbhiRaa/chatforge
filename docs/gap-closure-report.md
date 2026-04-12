# Gap Closure Report

## Summary

All 16 items from the gap audit have been implemented across 4 priority batches.

**Before:** 230 tests (162 server + 68 widget)
**After:** 529 tests (437 server + 18 dashboard + 74 widget)

## Items

| # | Item | Priority | Status |
|---|------|----------|--------|
| 1 | Auth Rate Limiting | P0 | Fixed |
| 2 | Config/Settings Data Flow Bug | P0 | Fixed |
| 3 | Dashboard Error Handling | P0 | Fixed |
| 4 | Fire-and-Forget Logging in Chat | P0 | Fixed |
| 5 | Content-Sync Tests | P1 | Fixed |
| 6 | Analytics Service Tests | P1 | Fixed |
| 7 | Webhook Retry Logic | P1 | Fixed |
| 8 | Widget Config Completeness | P1 | Fixed |
| 9 | CI/CD Pipeline | P2 | Fixed |
| 10 | Dockerfile + Docker Compose | P2 | Fixed |
| 11 | Per-Tenant Rate Limiting | P2 | Fixed |
| 12 | Shopify Adapter Guard | P2 | Fixed |
| 13 | Password Reset Flow | P2 | Fixed |
| 14 | Dashboard Component Tests | P3 | Fixed |
| 15 | Widget Session Recovery | P3 | Fixed |
| 16 | Prometheus Metrics | P3 | Fixed |

## New Files Created

### Server
- `src/modules/auth/__tests__/auth.rate-limit.test.ts` — auth rate limit tests
- `src/modules/auth/__tests__/auth.password-reset.test.ts` — password reset tests
- `src/modules/lead/webhook.worker.ts` — BullMQ webhook delivery with retry
- `src/modules/lead/__tests__/webhook.worker.test.ts` — webhook worker tests
- `src/modules/integration/__tests__/content-sync.service.test.ts` — 35 content-sync tests
- `src/modules/analytics/__tests__/analytics.service.test.ts` — 23 analytics tests
- `src/modules/chat/__tests__/chat.history.test.ts` — session history endpoint tests
- `src/middleware/metrics.ts` — Prometheus metrics middleware
- `src/middleware/__tests__/metrics.test.ts` — metrics tests
- `src/lib/email.ts` — email utility (nodemailer with dev fallback)

### Dashboard
- `src/components/ErrorBanner.tsx` — reusable error display with retry
- `src/components/ErrorBoundary.tsx` — global React error boundary
- `src/__tests__/ErrorBanner.test.tsx` — 4 tests
- `src/__tests__/LoginPage.test.tsx` — 4 tests
- `src/__tests__/KnowledgePage.test.tsx` — 4 tests
- `src/__tests__/WidgetConfigPage.test.tsx` — 3 tests
- `src/__tests__/ConversationsPage.test.tsx` — 3 tests

### Infrastructure
- `.github/workflows/ci.yml` — CI/CD pipeline (lint, typecheck, test, build)
- `Dockerfile` — multi-stage production build
- `docker-compose.prod.yml` — production compose with postgres + redis
- `.dockerignore`

### Schema
- `prisma/schema.prisma` — added PasswordReset model

## New Endpoints
- `POST /api/auth/forgot-password` — request password reset email
- `POST /api/auth/reset-password` — reset password with token
- `GET /api/chat/history` — retrieve session message history
- `GET /metrics` — Prometheus metrics endpoint

## Key Changes
- IntegrationsPage now writes `config.woocommerce` (nested) instead of flat `settings` keys
- TenantService.update() deep-merges config/settings instead of overwriting
- Auth routes rate limited (5 req/min login/register, 10 req/min refresh)
- Chat service post-response operations wrapped in try/catch with pino logging
- All dashboard pages show ErrorBanner on API failure instead of blank screens
- Webhooks delivered via BullMQ with 3 retries + exponential backoff
- Widget config dashboard has botName, companyName, darkMode fields
- Shopify adapter throws clear 400 error at factory level
- Widget recovers prior conversation on page reload
- HTTP request metrics tracked via prom-client
