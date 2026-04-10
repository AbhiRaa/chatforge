# Code Quality Review

Reviewed: 2026-04-10
Scope: Full codebase -- packages/core, packages/server, packages/widget, packages/dashboard

---

## Critical Issues

### C1. Analytics routes lack authentication middleware
**Category:** error-handling / security
**File:** `packages/server/src/modules/analytics/analytics.router.ts`, lines 1-19
**File:** `packages/server/src/app.ts`, line 42

The analytics router is mounted at `/api/analytics` without any auth middleware. The `POST /events` endpoint accepts unauthenticated event tracking (uses `res.locals.tenantId`, which is never set because `resolveTenant` is not applied), and the `GET /` endpoint uses `req.user!.tenantId` but `requireAuth` is never applied, so `req.user` will always be undefined, causing a runtime crash on every request.

**Recommended fix:** Add `resolveTenant` for the POST endpoint and `requireAuth, requireAdminOrAbove` for the GET endpoint, or apply tenant resolver at the app level:
```ts
router.post('/events', resolveTenant, ...);
router.get('/', requireAuth, requireAdminOrAbove, ...);
```

### C2. Analytics aggregation worker receives empty date string from scheduler
**Category:** error-handling
**File:** `packages/server/src/modules/analytics/analytics.worker.ts`, lines 219-220

When `scheduleAnalyticsAggregation` creates the scheduled job, the `date` field is set to `''` (empty string) with a comment "Will be set to yesterday's date at runtime", but nothing actually sets it. The `processAnalyticsAggregation` function constructs `new Date('' + 'T00:00:00.000Z')` which produces an Invalid Date, causing all queries to return no results and silently produce zero-value aggregations.

**Recommended fix:** Compute yesterday's date at execution time inside `processAnalyticsAggregation`:
```ts
const dateStr = job.data.date || new Date(Date.now() - 86400000).toISOString().slice(0, 10);
```

### C3. Error handler does not log errors
**Category:** logging / error-handling
**File:** `packages/server/src/middleware/error-handler.ts`, lines 5-19

The centralized error handler catches all errors but never logs them. Unhandled 500 errors will return "Internal server error" to the client with no server-side log entry, making production debugging impossible.

**Recommended fix:** Inject the pino logger and log all non-4xx errors with stack traces:
```ts
if (status >= 500) {
  req.log.error({ err, url: req.url, method: req.method }, 'Unhandled server error');
}
```

### C4. `updateWidgetConfig` accepts unvalidated `req.body`
**Category:** error-handling / security
**File:** `packages/server/src/modules/admin/admin.controller.ts`, line 52

The `updateWidgetConfig` method passes `req.body` directly to the service without Zod validation, despite a `WidgetConfigSchema` being defined in `tenant.schema.ts`. An attacker could inject arbitrary JSON into the tenant config, potentially overwriting WooCommerce credentials or other nested config fields.

**Recommended fix:** Validate with `WidgetConfigSchema.parse(req.body)` before passing to service.

### C5. `onboardingController.createApiKey` bypasses Zod validation
**Category:** error-handling / security
**File:** `packages/server/src/modules/onboarding/onboarding.controller.ts`, lines 26-28

The `createApiKey` method manually destructures `req.body as { type: string; label?: string }` instead of using the already-defined `CreateApiKeySchema`. The `as` cast skips runtime validation entirely.

**Recommended fix:** Use `CreateApiKeySchema.parse(req.body)`.

### C6. `integrationController.triggerSync` does not validate input with schema
**Category:** error-handling
**File:** `packages/server/src/modules/integration/integration.controller.ts`, lines 10-11

`TriggerSyncSchema` exists in `integration.schema.ts` but is never imported or used. The controller reads `req.body.tenantId` directly without validation.

**Recommended fix:** Use `TriggerSyncSchema.parse(req.body)`.

---

## High Priority

### H1. Repeated ad-hoc error creation pattern needs an `AppError` class
**Category:** duplication / architecture
**Files:** Multiple -- `tenant.service.ts` (5 occurrences), `admin.service.ts` (2), `auth.service.ts` (2), `api-key.service.ts` (2), `onboarding.service.ts` (1), `custom.adapter.ts` (1), `chat.service.ts` (1)

The pattern `(error as Error & { statusCode?: number }).statusCode = N` is repeated 14+ times across the codebase. This is fragile, requires an unsafe type assertion every time, and is easy to get wrong. Only `auth.service.ts` has a helper (`createAuthError`), but it is not shared.

**Recommended fix:** Create a shared `AppError` class in `packages/core` or `packages/server/src/lib/`:
```ts
export class AppError extends Error {
  constructor(message: string, public readonly statusCode: number) {
    super(message);
    this.name = 'AppError';
  }
}
```

### H2. Dead code: `packages/server/src/jobs/` directory
**Category:** dead-code
**Files:** `packages/server/src/jobs/index.ts`, `packages/server/src/jobs/analytics.worker.ts`, `packages/server/src/jobs/indexing.worker.ts`

The entire `jobs/` directory contains placeholder stubs (`throw new Error('Not implemented')`) from an earlier phase. The actual worker implementations live in `modules/analytics/analytics.worker.ts`, `modules/integration/sync.worker.ts`, and `modules/usage/usage.worker.ts`. Nothing imports from `jobs/`. This dead code is confusing and misleading.

**Recommended fix:** Delete the `packages/server/src/jobs/` directory.

### H3. Dead code: `packages/server/src/lib/llm-client.ts` and `embedding-client.ts`
**Category:** dead-code
**Files:** `packages/server/src/lib/llm-client.ts`, `packages/server/src/lib/embedding-client.ts`

These are re-export shim files that are never imported by anything. The actual exports go through `lib/index.ts` -> `lib/llm/index.ts` and `lib/embedding/index.ts`.

**Recommended fix:** Delete both files.

### H4. Unused Zod schemas defined but never imported
**Category:** dead-code
**Files:**
- `packages/server/src/modules/tenant/tenant.schema.ts` -- `WidgetConfigSchema`, `WidgetConfigInput` (defined but never used for validation)
- `packages/server/src/modules/integration/integration.schema.ts` -- `TriggerSyncSchema`, `TriggerSyncInput`, `GetJobSchema`, `GetJobInput`
- `packages/server/src/modules/api-key/api-key.schema.ts` -- `RevokeApiKeySchema`, `RevokeApiKeyInput`, `RotateApiKeySchema`, `RotateApiKeyInput`
- `packages/core/src/types/product.ts` -- `PaginatedResultSchema` (function, never called)

These schemas are defined but never imported or used for validation. This is related to C4, C5, and C6 above -- the schemas exist but controllers skip validation.

**Recommended fix:** Wire the schemas into their respective controllers/services.

### H5. `PrismaClient` imported but unused in `vector-store.ts`
**Category:** dead-code / typescript
**File:** `packages/server/src/lib/vector-store.ts`, line 1

`PrismaClient` is imported at the top level and also used as a constructor parameter type for `PgVectorStore`, but since `getDatabase()` already returns a `PrismaClient`, the import is used. However, the `PgVectorStore` class is not exported and is only instantiated internally, so the explicit `PrismaClient` import for the private constructor type is fine. No action needed.

### H6. Stop-words list duplicated between analytics service and analytics worker
**Category:** duplication
**Files:** `packages/server/src/modules/analytics/analytics.service.ts` line 175, `packages/server/src/modules/analytics/analytics.worker.ts` line 67

The exact same stop-words `Set` is defined in both files. Any changes would need to be made in two places.

**Recommended fix:** Extract to a shared utility, e.g., `packages/server/src/lib/text-utils.ts`.

### H7. Keyword extraction logic duplicated between analytics service and worker
**Category:** duplication
**Files:** `packages/server/src/modules/analytics/analytics.service.ts` lines 165-189 (`getPopularQuestions`), `packages/server/src/modules/analytics/analytics.worker.ts` lines 76-94

Both files implement identical word-frequency-counting logic for extracting keywords from user messages.

**Recommended fix:** Extract to a shared function like `extractKeywords(messages: string[], limit: number)`.

### H8. Missing test coverage for controllers
**Category:** testing
**Files:** All controller files have zero test coverage:
- `packages/server/src/modules/chat/chat.controller.ts`
- `packages/server/src/modules/auth/auth.controller.ts`
- `packages/server/src/modules/admin/admin.controller.ts`
- `packages/server/src/modules/analytics/analytics.controller.ts`
- `packages/server/src/modules/knowledge/knowledge.controller.ts`
- `packages/server/src/modules/integration/integration.controller.ts`
- `packages/server/src/modules/tenant/tenant.controller.ts`
- `packages/server/src/modules/onboarding/onboarding.controller.ts`
- `packages/server/src/modules/usage/usage.controller.ts`
- `packages/server/src/modules/widget/widget.controller.ts`

Controllers handle request parsing, Zod validation, and response formatting. The lack of controller tests means the Zod validation paths (which throw on invalid input) are untested, and the SSE streaming response construction in `chat.controller.ts` is particularly complex and untested.

**Recommended fix:** Add integration tests using supertest for at least the critical paths (chat messages, auth login/register, widget config).

### H9. Missing test coverage for middleware
**Category:** testing
**Files:**
- `packages/server/src/middleware/tenant-resolver.ts` -- no tests
- `packages/server/src/middleware/auth.ts` -- no tests
- `packages/server/src/middleware/rate-limit.ts` -- no tests
- `packages/server/src/middleware/error-handler.ts` -- no tests

These are critical security components (authentication, authorization, API key resolution, rate limiting). The tenant resolver in particular has complex logic with dual-path lookup (new ApiKey table + legacy fallback) and fire-and-forget updates.

**Recommended fix:** Add unit tests for each middleware, especially testing auth rejection paths, rate limit enforcement, and tenant resolution edge cases.

### H10. Missing test coverage for TenantService
**Category:** testing
**File:** `packages/server/src/modules/tenant/tenant.service.ts`

No test file exists for `TenantService`, which handles CRUD operations including tenant creation with API key generation, tenant deletion (cascading), and widget config updates. The `create` method has branching logic for `skipLegacyKey` that is untested.

**Recommended fix:** Add `packages/server/src/modules/tenant/__tests__/tenant.service.test.ts`.

---

## Medium Priority

### M1. `req.user!` non-null assertions throughout admin controllers
**Category:** typescript
**Files:** `packages/server/src/modules/admin/admin.controller.ts` (lines 9, 15, 28, 36, 44, 51, 57, 64, 69), `packages/server/src/modules/onboarding/onboarding.controller.ts` (lines 20, 26, 49, 58), `packages/server/src/modules/usage/usage.controller.ts` (line 9), `packages/server/src/modules/analytics/analytics.controller.ts` (line 19)

These rely on the `requireAuth` middleware having already set `req.user`, but the `!` assertion bypasses TypeScript's null checking. If a route is accidentally mounted without `requireAuth`, this would crash at runtime with an unhelpful error.

**Recommended fix:** Create a helper `getAuthUser(req: Request): JwtPayload` that throws a proper 401 AppError if `req.user` is undefined.

### M2. `res.locals` used with `as string` type assertions for tenant context
**Category:** typescript
**Files:** `packages/server/src/modules/chat/chat.controller.ts` (lines 16-17, 113, 151), `packages/server/src/modules/knowledge/knowledge.controller.ts` (lines 12, 19, 25, 32), `packages/server/src/modules/analytics/analytics.controller.ts` (line 12), `packages/server/src/modules/integration/integration.controller.ts` (line 11)

`res.locals['tenantId'] as string` is repeated throughout controllers. This is fragile -- if the middleware sets the field with a different name or type, the assertion silently succeeds at compile time.

**Recommended fix:** Create a typed helper `getTenantId(res: Response): string` that throws if the value is missing, and call it consistently.

### M3. `getConversation` and `listConversations` lack return type annotations
**Category:** typescript
**File:** `packages/server/src/modules/chat/chat.service.ts`, lines 437, 461

These public methods rely on Prisma type inference for their return types, which is fragile and makes the API contract implicit.

**Recommended fix:** Add explicit return type annotations.

### M4. Missing return type annotations on multiple service methods
**Category:** typescript
**Files:**
- `packages/server/src/modules/tenant/tenant.service.ts` -- `create`, `getById`, `list`, `update`, `delete`, `getWidgetConfig`, `updateWidgetConfig`
- `packages/server/src/modules/admin/admin.service.ts` -- `getDashboardMetrics`, `getAnalyticsData`, `getLeads`, `getWidgetConfig`, `updateWidgetConfig`, `getKnowledgeDocuments`, `getIntegrationStatus`
- `packages/server/src/modules/knowledge/knowledge.service.ts` -- `ingest`, `listDocuments`
- `packages/server/src/modules/lead/lead.service.ts` -- `capture`
- `packages/server/src/modules/analytics/analytics.service.ts` -- `track`, `getPopularQuestions`, `getBusiestHours`, `getDailyAggregates`

Public service methods should have explicit return types to enforce API contracts and improve IDE support.

### M5. `chatService.sendMessage` (non-streaming) appears unused
**Category:** dead-code
**File:** `packages/server/src/modules/chat/chat.service.ts`, lines 174-239

The `sendMessage` method (non-streaming) is only used in tests, never called from any controller or route. The controller exclusively uses `sendMessageStream`. This method will drift out of sync with the streaming version over time (e.g., it doesn't track usage, doesn't detect product intent, doesn't detect handoff, doesn't capture leads).

**Recommended fix:** Either remove the method or mark it as deprecated, noting that it's kept only for non-SSE fallback scenarios.

### M6. `WooCommerceConfig` credentials logged in sync worker job data
**Category:** logging / security
**File:** `packages/server/src/modules/integration/sync.worker.ts`, lines 14-15, 67-72, 89-94

The `ProductSyncJobData` includes `wooCommerceConfig` which contains `consumerKey` and `consumerSecret`. BullMQ stores job data in Redis, meaning these secrets are persisted in plaintext in Redis and are visible in the admin jobs endpoint (`GET /api/admin/jobs` returns `job.data`).

**Recommended fix:** Do not store credentials in job data. Instead, store only the `tenantId` and look up the WooCommerce config from the database inside the worker process function. Also, ensure the `getJobs` endpoint filters sensitive fields from job data.

### M7. Widget module skips the controller-service pattern
**Category:** architecture
**File:** `packages/server/src/modules/widget/widget.controller.ts`

The widget controller directly calls `prisma.apiKey.findUnique()` and `prisma.tenant.findUnique()` instead of going through a service layer. It also duplicates API key resolution logic that already exists in `tenant-resolver.ts` middleware and `ApiKeyService.resolveByHash()`.

**Recommended fix:** Extract widget config logic into a `WidgetService` and reuse `ApiKeyService` for key resolution.

### M8. Lead module has no router or controller
**Category:** architecture
**File:** `packages/server/src/modules/lead/lead.service.ts`

The `LeadService` is used by `ChatController` and `AdminService`, but there is no `lead.router.ts` or `lead.controller.ts`. This is fine if leads are only managed through other endpoints, but the module structure is inconsistent. The lead capture endpoint (`POST /api/chat/leads`) is handled by `ChatController`, which is a slight violation of the module pattern.

**Recommended fix:** Consider creating a `lead.controller.ts` and `lead.router.ts` for dedicated lead management, or document the intentional deviation.

### M9. `parseDuration` does not handle week units or `30d` format from env config
**Category:** error-handling
**File:** `packages/server/src/modules/auth/auth.service.ts`, lines 176-188

The `parseDuration` function only handles single-character units (`s`, `m`, `h`, `d`) but the default `REFRESH_TOKEN_EXPIRES_IN` is `'30d'` which works. However, common JWT duration formats like `'7d'`, `'2w'`, or `'1y'` would silently fall back to 30 days. The function should either support more formats or validate input more strictly.

### M10. Duplicate API key resolution logic across three files
**Category:** duplication
**Files:**
- `packages/server/src/middleware/tenant-resolver.ts` lines 16-33
- `packages/server/src/modules/widget/widget.controller.ts` lines 34-49
- `packages/server/src/modules/api-key/api-key.service.ts` lines 123-147

All three implement the same pattern: hash the key, look up in ApiKey table, check revokedAt, fall back to legacy Tenant.apiKey. The widget controller even duplicates the fire-and-forget `lastUsedAt` update.

**Recommended fix:** Consolidate into `ApiKeyService.resolveByHash()` and call it from both the middleware and the widget controller.

---

## Low Priority

### L1. `any` type used in test files
**Category:** typescript
**Files:** `packages/server/src/modules/integration/__tests__/woocommerce.adapter.test.ts` line 38, `packages/server/src/modules/integration/__tests__/order-tracking.test.ts` line 44

Both use `let fetchSpy: any` with an eslint-disable comment. This is a test-only concern.

**Recommended fix:** Type as `ReturnType<typeof vi.spyOn<typeof globalThis, 'fetch'>>` or simply `vi.SpyInstance`.

### L2. `console.error` used in widget instead of structured logging
**Category:** logging
**File:** `packages/widget/src/index.ts`, line 31

Uses `console.error('[ChatForge] Failed to initialize widget:', err)`. This is acceptable for a client-side widget (no pino in browser), but the `[ChatForge]` prefix leaks the product name in a white-label context.

**Recommended fix:** Change to a generic prefix or make it configurable: `[Chat Widget]`.

### L3. Vite config files use `export default` (convention violation)
**Category:** architecture
**Files:** `packages/dashboard/vite.config.ts`, `packages/widget/vite.config.ts`

The project convention says "NO default exports -- use named exports everywhere." However, Vite requires `export default` for its config, so this is an unavoidable exception.

**Recommended fix:** No action needed. Optionally add a comment noting the Vite requirement.

### L4. `locale` property defined in WidgetConfig but never used
**Category:** dead-code
**File:** `packages/widget/src/types.ts`, line 8

The `locale?: string` property is defined in the `WidgetConfig` interface but is never read or used anywhere in the widget code.

**Recommended fix:** Remove it, or implement locale support.

### L5. `ENCRYPTION_KEY` documented but not implemented
**Category:** dead-code / documentation
**File:** `CLAUDE.md` mentions `ENCRYPTION_KEY` as an environment variable "for tenant API key encryption," but it is not present in the `EnvSchema` (`config/env.ts`) and is never referenced in the codebase. API keys are hashed with SHA-256 instead.

**Recommended fix:** Remove from CLAUDE.md documentation, or implement encryption at rest for stored API key hashes.

### L6. `botName` in widget header -- small inconsistency
**Category:** architecture
**File:** `packages/widget/src/ui/chat-window.ts`, line 31

The header uses `tenantConfig.botName ?? tenantConfig.tenantName` as the displayed name. However, the widget controller (`widget.controller.ts` lines 61-62) sets `tenantName` from `config.companyName ?? tenant.name` and `botName` from `config.botName ?? tenant.name`. If `companyName` is set but `botName` is not, both fields will differ. The logic is correct but could be clearer.

### L7. Hardcoded product intent keywords in ChatService
**Category:** architecture
**File:** `packages/server/src/modules/chat/chat.service.ts`, lines 139-147

The `detectProductIntent` function uses a hardcoded list of keywords. Some are domain-specific ("stethoscope") and should not be in the generic chat service.

**Recommended fix:** Move the keyword list to tenant config or a separate constant file. Remove domain-specific terms like "stethoscope" from the generic list.

### L8. `chatService.sendMessage` inconsistency with `sendMessageStream`
**Category:** architecture
**File:** `packages/server/src/modules/chat/chat.service.ts`

The non-streaming `sendMessage` method (line 174) does not include product search, lead capture, handoff detection, or usage tracking, while `sendMessageStream` (line 241) includes all of these. If the non-streaming method is ever used, it will provide a degraded experience.

**Recommended fix:** Same as M5 -- either remove or align behavior.

---

## Positive Findings

### P1. Consistent module structure
All server modules follow the `controller.ts -> service.ts` pattern (with the minor exception of the widget module noted in M7). Routers are cleanly separated and use the `.catch(next)` pattern to forward async errors to the centralized handler.

### P2. Excellent Zod schema design
Core type definitions use Zod schemas with proper defaults, optional fields, and enum validation. The chat, auth, knowledge, and onboarding schemas are well-structured with appropriate constraints.

### P3. Tenant isolation is comprehensive
Every database query includes `tenantId` scoping. The `resolveTenant` middleware correctly extracts tenant context from API keys, and services consistently filter by `tenantId`. Tests explicitly verify tenant isolation.

### P4. Adapter pattern well-implemented
Both the LLM provider pattern (`OpenAIProvider`, `AnthropicProvider`) and the platform adapter pattern (`WooCommerceAdapter`, `ShopifyAdapter`, `CustomAdapter`) are cleanly implemented with proper interfaces and factory functions.

### P5. Good error propagation in async routes
All route handlers use `.catch(next)` to propagate errors to the centralized error handler, preventing unhandled promise rejections.

### P6. Security-aware API key design
API keys use SHA-256 hashing (never stored in plaintext), have proper key prefix conventions (`pk_`/`sk_`), support revocation and rotation, and track `lastUsedAt`. The key resolution includes backward compatibility with legacy keys.

### P7. Strong test coverage for core business logic
Chat service tests cover streaming, handoff detection, lead capture, product recommendations, and multi-language prompts. Integration tests for WooCommerce, order tracking, and product search are thorough with realistic fixture data. 162+ server tests covering the main service layer.

### P8. Widget Shadow DOM isolation
The widget correctly uses Shadow DOM for style isolation, generates unique visitor/session IDs, handles localStorage failures gracefully, and supports dark mode / RTL / reduced motion preferences.

### P9. BullMQ worker architecture
Job scheduling with cron patterns, exponential backoff retries, completed/failed job retention limits, and proper error handling in workers is well-designed.

### P10. Named exports enforced consistently
No default exports exist in the source code (only in Vite config files where required by the framework). All modules use named exports throughout.
