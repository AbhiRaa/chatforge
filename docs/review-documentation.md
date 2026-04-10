# Documentation Review

**Date:** 2026-04-10
**Scope:** Full codebase documentation audit of ChatForge monorepo
**Files reviewed:** 80+ source files across packages/core, packages/server, packages/widget, packages/dashboard

---

## Critical Gaps

### CG-1: No README.md at any level
- **Category:** readme
- **Description:** There is no `README.md` in the repository root, nor in any package directory (`packages/core/`, `packages/server/`, `packages/widget/`, `packages/dashboard/`). A new developer or contributor has zero onboarding documentation beyond `CLAUDE.md`, which is an AI-facing context file, not a human-readable setup guide.
- **What to add:** Root `README.md` with project overview, prerequisites (Node 20, pnpm, PostgreSQL 16+pgvector, Redis 7), installation steps, dev workflow, architecture diagram, and links to package-level docs. Each package should have its own `README.md` with package-specific setup and usage.

### CG-2: No .env.example file
- **Category:** env
- **Description:** No `.env.example` file exists anywhere in the repo. The env schema in `packages/server/src/config/env.ts` defines 18 environment variables, but there is no template file for developers to copy. A new developer must reverse-engineer required env vars from source code.
- **File path:** Missing file; should be at `packages/server/.env.example` or repository root
- **What to add:** Create `.env.example` listing all 18 env vars from the `EnvSchema` with descriptions and example values (see HG-1 for the full list).

### CG-3: No API documentation for external consumers
- **Category:** api-docs
- **Description:** There is no OpenAPI/Swagger spec, no Postman collection, no API docs page, and no standalone API reference of any kind. Widget integrators and tenant admins have no way to discover available endpoints, required headers, request/response formats, or authentication flows. The codebase has 10 router files defining 35+ endpoints with zero external documentation.
- **What to add:** At minimum, create an OpenAPI 3.0 spec (can be auto-generated from Zod schemas). Ideally, add swagger-ui-express or similar to serve interactive API docs at `/api/docs`.

---

## High Priority

### HG-1: CLAUDE.md lists ENCRYPTION_KEY env var that does not exist in code
- **Category:** claude-md
- **File path:** `/Users/abhinav/Development/chatforge/CLAUDE.md` (line 75)
- **Description:** CLAUDE.md lists `ENCRYPTION_KEY -- for tenant API key encryption` as an environment variable, but this variable is never referenced anywhere in the codebase. API keys are hashed with SHA-256 (not encrypted), so `ENCRYPTION_KEY` is not used. This is misleading.
- **What to fix:** Remove `ENCRYPTION_KEY` from the Environment Variables section. Add the 13 env vars that actually exist but are unlisted (see full list below).

### HG-2: CLAUDE.md Environment Variables section is severely incomplete
- **Category:** claude-md
- **File path:** `/Users/abhinav/Development/chatforge/CLAUDE.md` (lines 69-75)
- **Description:** CLAUDE.md lists only 5 env vars but the actual `EnvSchema` in `packages/server/src/config/env.ts` defines 18. Missing from CLAUDE.md:
  - `NODE_ENV` (development/production/test)
  - `PORT` (default 3000)
  - `API_BASE_URL` (used in onboarding for embed script URL)
  - `JWT_EXPIRES_IN` (default 7d)
  - `REFRESH_TOKEN_EXPIRES_IN` (default 30d)
  - `LLM_PROVIDER` (openai or anthropic)
  - `ANTHROPIC_API_KEY` (for Anthropic LLM provider)
  - `EMBEDDING_PROVIDER` (currently only openai)
  - `EMBEDDING_MODEL` (default text-embedding-3-small)
  - `VECTOR_DIMENSIONS` (default 1536)
  - `CORS_ORIGINS` (default http://localhost:5173)
  - `RATE_LIMIT_WINDOW_MS` and `RATE_LIMIT_MAX_REQUESTS`
  - `BULL_REDIS_URL` (separate Redis URL for BullMQ)
- **What to fix:** List all 18 env vars with descriptions and defaults.

### HG-3: CLAUDE.md lists commands that do not exist
- **Category:** claude-md
- **File path:** `/Users/abhinav/Development/chatforge/CLAUDE.md` (lines 57-67)
- **Description:** Several listed commands do not exist in any `package.json`:
  - `pnpm dev:server` -- not defined in root package.json. User would need `pnpm --filter @chatforge/server dev` or a turbo filter.
  - `pnpm dev:widget` -- not defined in root package.json.
  - `pnpm dev:dashboard` -- not defined in root package.json.
  - `pnpm test:server` -- not defined in root package.json.
  - `pnpm db:migrate` -- only defined in `packages/server/package.json`, not root. Must be run as `pnpm --filter @chatforge/server db:migrate`.
  - `pnpm db:seed` -- not defined anywhere in any package.json.
  - `pnpm db:studio` -- only defined in `packages/server/package.json`, not root.
- **What to fix:** Either add these as root-level scripts (e.g., `"dev:server": "turbo run dev --filter=@chatforge/server"`) or update CLAUDE.md to use the correct invocation (e.g., `pnpm --filter @chatforge/server dev`).

### HG-4: No `lint` script in any package
- **Category:** claude-md
- **File path:** `/Users/abhinav/Development/chatforge/CLAUDE.md` (line 64)
- **Description:** CLAUDE.md lists `pnpm lint -- lint all packages`, and the root `package.json` has `"lint": "turbo run lint"`, and `turbo.json` defines a `lint` task. However, no individual package defines a `lint` script. Running `pnpm lint` will succeed but do nothing because there are no leaf-level lint implementations. No ESLint config files were found either.
- **What to fix:** Either add ESLint configuration and lint scripts to each package, or remove the `lint` command from CLAUDE.md until it is implemented.

### HG-5: Zero JSDoc on all router files (10 files, 35+ endpoints)
- **Category:** jsdoc
- **Description:** None of the 10 router files have any JSDoc comments on route handlers. No endpoint has documented HTTP method, path, expected request body/params/query, response format, authentication requirements, or error codes.
- **Affected files:**
  - `packages/server/src/modules/chat/chat.router.ts` -- 5 endpoints, 0 JSDoc
  - `packages/server/src/modules/admin/admin.router.ts` -- 9 endpoints, 0 JSDoc
  - `packages/server/src/modules/tenant/tenant.router.ts` -- 5 endpoints, 0 JSDoc
  - `packages/server/src/modules/widget/widget.router.ts` -- 1 endpoint, 0 JSDoc
  - `packages/server/src/modules/integration/integration.router.ts` -- 2 endpoints, 0 JSDoc
  - `packages/server/src/modules/auth/auth.router.ts` -- 3 endpoints, 0 JSDoc
  - `packages/server/src/modules/knowledge/knowledge.router.ts` -- 4 endpoints, 0 JSDoc
  - `packages/server/src/modules/analytics/analytics.router.ts` -- 2 endpoints, 0 JSDoc
  - `packages/server/src/modules/onboarding/onboarding.router.ts` -- 5 endpoints, 0 JSDoc
  - `packages/server/src/modules/usage/usage.router.ts` -- 1 endpoint, 0 JSDoc
- **What to add:** JSDoc on each route with `@method`, `@path`, `@description`, `@param`, `@returns`, `@auth`, `@example`.

### HG-6: Zero JSDoc on all controller methods (10 files, 40+ methods)
- **Category:** jsdoc
- **Description:** No controller class or method has any JSDoc comments. Controllers are the API boundary -- they define request parsing, validation schemas used, and response shapes.
- **Affected files:** All 10 `*.controller.ts` files listed above.
- **What to add:** At minimum, JSDoc on each public method describing the endpoint it handles, expected input, and response format.

---

## Medium Priority

### MG-1: Zero JSDoc on all service public methods (13 files, 60+ methods)
- **Category:** jsdoc
- **Description:** No service file has JSDoc on any public method. The only JSDoc in the entire server codebase is on two helper functions in `packages/server/src/modules/chat/productSearch.service.ts` (`parsePrice` and `parseProductFromChunk`). All other services -- `ChatService`, `AdminService`, `TenantService`, `KnowledgeService`, `AuthService`, `AnalyticsService`, `LeadService`, `OnboardingService`, `ApiKeyService`, `UsageService`, `SyncService`, `OrderTrackingService`, `ProductSearchService` -- have zero documentation.
- **Affected files:** All 13 `*.service.ts` files
- **What to add:** JSDoc with `@param` and `@returns` on all public methods. Priority: `ChatService.sendMessageStream()`, `KnowledgeService.ingest()`, `AuthService.login()`, `OnboardingService.onboard()`, `ApiKeyService.create()`.

### MG-2: Zero JSDoc on all core type definitions (12 files, 20+ interfaces)
- **Category:** jsdoc
- **Description:** None of the 12 type files in `packages/core/src/types/` have JSDoc comments on interfaces, types, or individual properties. These are the shared types used across all packages. Developers must read Zod schemas to understand field meanings (e.g., what is `metadata` in `ChatMessage`? what is `sourceId` in `KnowledgeDocument`?).
- **Affected files:** All files in `packages/core/src/types/`
- **What to add:** JSDoc on each exported interface/type and on non-obvious properties.

### MG-3: Zero JSDoc on LLM adapter interfaces and implementations
- **Category:** jsdoc
- **Description:** The `LLMProvider` interface, `EmbeddingProvider` interface, and their implementations (`OpenAIProvider`, `AnthropicProvider`) have no JSDoc. These are key extension points.
- **Affected files:**
  - `packages/server/src/lib/llm/types.ts`
  - `packages/server/src/lib/llm/openai.provider.ts`
  - `packages/server/src/lib/llm/anthropic.provider.ts`
  - `packages/server/src/lib/embedding/types.ts`
- **What to add:** JSDoc on interfaces describing the contract, on each method, and on implementations noting model defaults and behavior.

### MG-4: Zero JSDoc on PlatformAdapter interface and implementations
- **Category:** jsdoc
- **Description:** The `PlatformAdapter` interface and its 3 implementations (`WooCommerceAdapter`, `ShopifyAdapter`, `CustomAdapter`) have no JSDoc. This is a key extension point for adding new e-commerce platforms.
- **Affected files:**
  - `packages/server/src/modules/integration/platform.adapter.ts`
  - `packages/server/src/modules/integration/shopify.adapter.ts`
  - `packages/server/src/modules/integration/custom.adapter.ts`
  - `packages/server/src/modules/integration/adapter.factory.ts`
- **What to add:** JSDoc on the interface and each method describing expected behavior, error handling, and pagination.

### MG-5: Widget public API has no JSDoc
- **Category:** jsdoc
- **Description:** The `ChatForgeWidget` class, its constructor, and its public methods (`mount()`, `toggle()`, `open()`, `close()`, `destroy()`) have no JSDoc. The `WidgetConfig` interface and other widget types in `packages/widget/src/types.ts` also lack documentation. Widget integrators have no documentation on configuration options or programmatic API.
- **Affected files:**
  - `packages/widget/src/widget.ts`
  - `packages/widget/src/types.ts`
  - `packages/widget/src/index.ts`
- **What to add:** JSDoc on `ChatForgeWidget` class, all public methods, `WidgetConfig` interface (each property), `TenantWidgetConfig`, `ProductCard`, etc.

### MG-6: CLAUDE.md says "Tailwind CSS" but dashboard uses Tailwind CSS v4
- **Category:** claude-md
- **File path:** `/Users/abhinav/Development/chatforge/CLAUDE.md` (line 27)
- **Description:** The Tech Stack section says "Dashboard: React 18 + TanStack Query + Tailwind CSS" but the Phase 4 section (line 85) correctly says "Tailwind CSS v4". The dashboard `package.json` confirms `tailwindcss: ^4.2.2` and uses `@tailwindcss/vite`. Additionally, the dashboard uses React 19 (not 18) per its dependencies: `"react": "^19.0.0"`.
- **What to fix:** Update Tech Stack to say "Tailwind CSS v4" and "React 19".

### MG-7: CLAUDE.md route paths in Phase 6 do not match app.ts mount paths
- **Category:** claude-md
- **File path:** `/Users/abhinav/Development/chatforge/CLAUDE.md` (line 89)
- **Description:** CLAUDE.md Phase 6 says API key management is at `GET/POST /api/admin/api-keys, DELETE /api/admin/api-keys/:id, POST /api/admin/api-keys/:id/rotate`. In `app.ts`, the onboarding router (which contains these routes) is mounted at `/api/admin`, so the actual paths are correct. However, the admin router is also mounted at `/api/admin`, meaning both `createAdminRouter()` and `createOnboardingRouter()` share the `/api/admin` prefix. The usage router is mounted at `/api/admin/usage` AND the integration router is also mounted at `/api/admin/jobs`. This overlapping mount structure should be documented clearly.
- **What to fix:** Add a clear route map section to CLAUDE.md or create a separate API routes document.

### MG-8: No documentation on middleware chain and authentication flow
- **Category:** api-docs
- **Description:** The codebase has two distinct auth mechanisms (API key via `x-api-key` header for widget/public routes, JWT Bearer token for admin/dashboard routes) but this is not documented anywhere. The middleware chain (tenant-resolver, rate-limiter, requireAuth, requireRole) and which endpoints use which auth is undocumented.
- **What to add:** Document the auth flows in CLAUDE.md or a separate auth guide.

---

## Low Priority

### LG-1: CLAUDE.md LLM model name may be outdated
- **Category:** claude-md
- **File path:** `/Users/abhinav/Development/chatforge/CLAUDE.md` (line 22)
- **Description:** CLAUDE.md says the Anthropic default model is not specified at all, but the code in `anthropic.provider.ts` uses `claude-haiku-4-5-20251001` as the default model. This is worth noting in the Tech Stack section.
- **What to fix:** Add the Anthropic model name to the Tech Stack or LLM section.

### LG-2: Zod schema files lack JSDoc
- **Category:** jsdoc
- **Description:** The 8 Zod schema files (chat.schema.ts, tenant.schema.ts, auth.schema.ts, etc.) have no JSDoc comments on individual fields. While Zod schemas are somewhat self-documenting, comments would help explain business rules (e.g., why message max length is 4000, what slug regex means).
- **Affected files:** All 8 `*.schema.ts` files in `packages/server/src/modules/`
- **What to add:** Inline comments or JSDoc on schema definitions.

### LG-3: Worker files lack JSDoc
- **Category:** jsdoc
- **Description:** The 3 BullMQ worker files (`sync.worker.ts`, `analytics.worker.ts`, `usage.worker.ts`) have no JSDoc on exported functions like `startSyncWorker()`, `scheduleProductSyncForAllTenants()`, `triggerProductSync()`, etc.
- **Affected files:** The 3 `*.worker.ts` files
- **What to add:** JSDoc on exported functions describing schedule patterns, job data, and behavior.

### LG-4: Queue module lacks JSDoc
- **Category:** jsdoc
- **File path:** `packages/server/src/lib/queue/index.ts`
- **Description:** The queue utility functions (`getQueue`, `createWorker`, `defaultJobOptions`, `closeAllQueues`) and the `QUEUE_NAMES` constant have no JSDoc.
- **What to add:** JSDoc on exported functions and constants.

### LG-5: `db:seed` command referenced in CLAUDE.md does not exist
- **Category:** claude-md
- **File path:** `/Users/abhinav/Development/chatforge/CLAUDE.md` (line 66)
- **Description:** `pnpm db:seed -- seed development data` is listed but no `db:seed` script exists in any package.json, and no seed file was found.
- **What to fix:** Either implement a seed script or remove the command from CLAUDE.md.

### LG-6: Prisma schema has no comments
- **Category:** jsdoc
- **File path:** `packages/server/prisma/schema.prisma`
- **Description:** The Prisma schema (265 lines, 15 models) has no `///` comments on models or fields. Prisma supports doc comments that appear in generated types.
- **What to add:** `///` comments on non-obvious fields (e.g., `apiKeyHash`, `revokedAt`, `webhookPushed`, `chunkCount`).

### LG-7: Dashboard package has no tests and minimal documentation
- **Category:** readme
- **File path:** `packages/dashboard/package.json`
- **Description:** The dashboard `package.json` has `"test": "vitest run --passWithNoTests"` but there appear to be no test files. There is no documentation on the dashboard's component structure, routing, or state management patterns.
- **What to add:** Package-level README with component structure, route definitions, and dev setup.

---

## Positive Findings

### PF-1: Zod schemas provide runtime validation documentation
- **Category:** jsdoc
- **Description:** All API inputs are validated with Zod schemas (`chat.schema.ts`, `tenant.schema.ts`, `auth.schema.ts`, `knowledge.schema.ts`, `analytics.schema.ts`, `onboarding.schema.ts`, `api-key.schema.ts`). The schemas themselves serve as a form of documentation for field types, constraints, and defaults. This is a strong pattern.

### PF-2: Core types are well-structured with Zod + TypeScript dual export
- **Category:** jsdoc
- **Description:** The `packages/core/src/types/` barrel file cleanly exports both Zod schemas and TypeScript types for all domain models. The pattern of co-locating runtime validation with compile-time types is excellent.

### PF-3: CLAUDE.md Current Status section is accurate and detailed
- **Category:** claude-md
- **Description:** Cross-referencing the Phase 1-6 descriptions against actual code confirms that all mentioned features are implemented. The descriptions accurately reflect what the code does. Specific verifications:
  - LLM adapters (OpenAI + Anthropic) exist in `lib/llm/`
  - PlatformAdapter with WooCommerce, Shopify stub, and Custom adapters exist
  - BullMQ workers for product sync, analytics aggregation, and usage flush exist
  - Lead capture, human handoff, analytics aggregation, product search all implemented
  - API key system with pk_/sk_ prefixes, SHA-256 hashing, rotation/revocation implemented
  - RBAC middleware with owner/admin/member roles implemented
  - Onboarding endpoint implemented
  - Usage tracking with Redis counters and hourly DB flush implemented

### PF-4: Architecture descriptions in CLAUDE.md are accurate
- **Category:** claude-md
- **Description:** The Architecture, Tech Stack, Multi-Tenant Architecture, and Key Design Decisions sections accurately describe the codebase. The adapter patterns (LLM, e-commerce), pgvector setup, widget IIFE bundle, and tenant-scoped queries are all implemented as described.

### PF-5: Module pattern is consistently followed
- **Category:** jsdoc
- **Description:** Every module follows the convention: `router.ts` -> `controller.ts` -> `service.ts` -> Prisma, with Zod `schema.ts` for validation. This consistency is self-documenting even without explicit JSDoc.

### PF-6: productSearch.service.ts has good JSDoc
- **Category:** jsdoc
- **File path:** `packages/server/src/modules/chat/productSearch.service.ts`
- **Description:** This file contains the only meaningful JSDoc in the server package: `parsePrice()`, `parseProductFromChunk()`, and `deduplicateByProductId()` all have descriptive JSDoc comments. This is the standard other files should follow.

### PF-7: Conventions section in CLAUDE.md is accurate
- **Category:** claude-md
- **Description:** Named exports (no default exports), module pattern, Zod validation, centralized error handler, pino logging, Vitest for tests, and conventional commits are all correctly described and consistently applied throughout the codebase.

---

## Summary Statistics

| Category | Files Reviewed | Items with JSDoc | Items Missing JSDoc |
|----------|---------------|-----------------|-------------------|
| Router files | 10 | 0 | 10 (35+ endpoints) |
| Controller files | 10 | 0 | 10 (40+ methods) |
| Service files | 13 | 1 partial | 12 (60+ methods) |
| Core type files | 12 | 0 | 12 (20+ interfaces) |
| LLM/Embedding types | 4 | 0 | 4 (2 interfaces, 3 classes) |
| Platform adapter types | 4 | 0 | 4 (1 interface, 3 classes) |
| Widget public API | 3 | 0 | 3 (1 class, 6+ interfaces) |
| Schema files | 8 | 0 | 8 |
| Worker files | 3 | 0 | 3 |

| Document | Status |
|----------|--------|
| Root README.md | Missing |
| Package READMEs (x4) | All missing |
| .env.example | Missing |
| OpenAPI/Swagger spec | Missing |
| API reference docs | Missing |
| CLAUDE.md accuracy | Mostly accurate; env vars section and commands section need updates |
