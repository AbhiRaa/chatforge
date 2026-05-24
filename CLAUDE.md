# ChatForge — White-Label AI Chatbot

## What is this?

A multi-tenant, white-label AI chatbot SaaS. Each tenant (client) gets their own chatbot trained on their product catalog, FAQs, and policies. First client: surgicalshoppe.co.in (medical equipment e-commerce on WordPress/WooCommerce, hosted on Hostinger).

## Architecture

- **Monorepo** with pnpm workspaces + Turborepo
- **packages/core** — shared types, utils, constants
- **packages/server** — Node.js + Express + TypeScript backend
- **packages/widget** — embeddable vanilla JS chat widget (bundled with Vite)
- **packages/dashboard** — React admin panel

## Tech Stack

- Runtime: Node.js 20+ / TypeScript 5.x strict mode
- API: Express with Zod validation
- DB: PostgreSQL 16 via Prisma ORM
- Cache: Redis 7 (sessions, rate limiting, pub/sub for SSE)
- Queue: BullMQ for background jobs (indexing, analytics aggregation)
- LLM: OpenAI GPT-4o-mini via official SDK (primary), with adapter pattern for swapping
- Embeddings: OpenAI text-embedding-3-small
- Vector Store: pgvector extension on same PostgreSQL (no external vector DB)
- Real-time: Server-Sent Events (SSE) for streaming chat responses
- Widget: Vanilla TypeScript, bundled to single IIFE file, loaded via <script> tag
- Dashboard: React 19 + TanStack Query + Tailwind CSS v4

## Conventions

- NO default exports — use named exports everywhere
- Module pattern: controller.ts → service.ts → repository/prisma calls
- All API inputs validated with Zod schemas (chat.schema.ts)
- All errors go through centralized error handler middleware
- Environment variables: validated at startup with Zod, fail fast
- Logging: pino (structured JSON logs)
- Tests: Vitest for unit tests, supertest for API integration tests
- Commits: conventional commits (feat:, fix:, refactor:, docs:, test:, chore:)

## Multi-Tenant Architecture

- Every request includes tenant context (resolved from API key or subdomain)
- Tenant middleware extracts tenant_id and injects into request context
- All database queries are tenant-scoped (WHERE tenant_id = ?)
- Prisma schema has tenant_id on every table except the tenants table itself
- Widget config is fetched per-tenant at initialization (colors, avatar, welcome message)

## Key Design Decisions

- **Adapter pattern for LLM**: packages/server/src/lib/llm/ has a LLMProvider interface. OpenAIProvider and AnthropicProvider implement it. Swap models without touching business logic.
- **Adapter pattern for e-commerce**: packages/server/src/modules/integration/ has a PlatformAdapter interface. WooCommerceAdapter implements it. Adding Shopify later = new adapter, zero changes elsewhere.
- **pgvector over Pinecone**: vectors stored in same PostgreSQL. No external dependency. Use HNSW index for fast similarity search.
- **Widget is framework-agnostic**: vanilla JS IIFE bundle. No React/Vue dependency. Works on any website with a <script> tag.

## Build & Dev Commands

- `pnpm dev` — start all packages in dev mode (turbo)
- `pnpm build` — build all packages
- `pnpm test` — run all tests
- `pnpm lint` — lint all packages
- `pnpm typecheck` — type-check all packages
- `pnpm clean` — remove dist directories
- `pnpm format` — format code with Prettier

Per-package commands (run from package directory or with `--filter`):

- `pnpm --filter @chatforge/server dev` — start server with tsx watch
- `pnpm --filter @chatforge/widget dev` — start widget in watch mode
- `pnpm --filter @chatforge/dashboard dev` — start dashboard Vite dev server
- `pnpm --filter @chatforge/server test` — run server tests
- `pnpm --filter @chatforge/server db:migrate` — run Prisma migrations
- `pnpm --filter @chatforge/server db:generate` — regenerate Prisma client
- `pnpm --filter @chatforge/server db:push` — push schema to database
- `pnpm --filter @chatforge/server db:studio` — open Prisma Studio

## Environment Variables (see .env.example)

Required:
- DATABASE_URL — PostgreSQL connection string (must have pgvector extension)
- JWT_SECRET — JWT signing secret (min 16 characters)

Optional (with defaults):
- NODE_ENV — `development` | `production` | `test` (default: `development`)
- PORT — server port (default: `3000`)
- API_BASE_URL — public base URL of the API (default: `http://localhost:3000`)
- REDIS_URL — Redis connection string (default: `redis://localhost:6379`)
- JWT_EXPIRES_IN — access token expiry (default: `15m`)
- REFRESH_TOKEN_EXPIRES_IN — refresh token expiry (default: `30d`)
- LLM_PROVIDER — `openai` | `anthropic` (default: `openai`)
- OPENAI_API_KEY — OpenAI API key (required if using OpenAI provider)
- ANTHROPIC_API_KEY — Anthropic API key (required if using Anthropic provider)
- EMBEDDING_PROVIDER — `openai` (default: `openai`)
- EMBEDDING_MODEL — embedding model name (default: `text-embedding-3-small`)
- VECTOR_DIMENSIONS — embedding dimensions (default: `1536`)
- CORS_ORIGINS — allowed origins, comma-separated (default: `http://localhost:5173`)
- RATE_LIMIT_WINDOW_MS — rate limit window in ms (default: `60000`)
- RATE_LIMIT_MAX_REQUESTS — max requests per window (default: `60`)
- BULL_REDIS_URL — Redis URL for BullMQ queues (default: `redis://localhost:6379`)

## Claude Code Setup

Project ships with hooks, skills, agents, and MCP servers checked into `.claude/` and `.mcp.json`. Restart your Claude Code session in this directory to pick them up on first use.

### MCP servers

- **context7** (project scope, `.mcp.json`) — live docs lookup for OpenAI/Anthropic/Prisma/React 19/Tailwind v4/etc.
- **postgres-local** (user scope) — read/write access to the local dev DB at `localhost:5432`.
- **postgres-prod-ro** (user scope, opt-in per developer) — read-only access to production. Setup:
  1. SSH to prod host, then `docker compose -f docker-compose.prod.yml exec postgres psql -U chatforge -d chatforge`.
  2. Create role:
     ```sql
     SELECT 'chatforge_ro_' || encode(gen_random_bytes(16), 'hex') AS ro_password \gset
     CREATE ROLE chatforge_readonly WITH LOGIN PASSWORD :'ro_password';
     GRANT CONNECT ON DATABASE chatforge TO chatforge_readonly;
     GRANT USAGE ON SCHEMA public TO chatforge_readonly;
     GRANT SELECT ON ALL TABLES IN SCHEMA public TO chatforge_readonly;
     GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO chatforge_readonly;
     ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO chatforge_readonly;
     ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON SEQUENCES TO chatforge_readonly;
     SELECT :'ro_password' AS save_this_password;
     ```
     Copy the printed password.
  3. SSH tunnel to your laptop: `ssh -L 5433:localhost:5432 your-prod-host` (leave running).
  4. Register the MCP server locally:
     ```bash
     claude mcp add --scope user postgres-prod-ro -- npx -y @modelcontextprotocol/server-postgres "postgresql://chatforge_readonly:PASSWORD@localhost:5433/chatforge"
     ```
  5. Sanity-check: a SELECT should work, an UPDATE/DELETE should fail with a permission error.

### Skills (`.claude/skills/`)

- `add-tenant`, `add-platform`, `implement` — feature scaffolding.
- `migration-guard` — pg_dump → `prisma migrate` → row-count verify → restore on failure. User-only.
- `golden-set-add` — add a fixture to `packages/server/src/modules/lead/__tests__/golden-set/`. User-only.

### Agents (`.claude/agents/`)

- `api-docs`, `performance-auditor`, `security-reviewer` — generic reviewers.
- `tenant-isolation-reviewer` — flags Prisma/Redis/route changes missing tenant scoping. Run before merging branches that touch `packages/server/src/modules/`.
- `lead-pipeline-reviewer` — defends Phase 8 invariants (confidence ladder, OOS AND-gate, scorer weights, webhook state machine). Run on any diff under `packages/server/src/modules/lead/`.

### Hooks (`.claude/settings.json`)

- PreToolUse: blocks writes to `.env*` files and bash calls hitting `surgicalshoppe.co.in`.
- PostToolUse: Prettier on `.ts`/`.tsx` writes/edits, Prisma format on `.prisma` writes, package-scoped `pnpm typecheck` on writes/edits under `packages/*/src/**`.

## Current Status

Phase 1 — RAG chat pipeline implemented. LLM adapters (OpenAI + Anthropic), embedding service with chunking, pgvector store, knowledge indexing/retrieval, chat with SSE streaming, tenant resolver middleware, Redis rate limiting.

Phase 2 (WooCommerce) — Platform integration module complete. PlatformAdapter interface, WooCommerce REST API v3 adapter (products, categories, orders, pagination, retry with exponential backoff), Shiprocket adapter for shipment tracking, BullMQ product sync job (6-hour schedule, content hash diffing, re-embed only changed), order tracking in chat (intent detection, WooCommerce + Shiprocket lookup, formatted responses), integration API endpoints (POST /api/integration/sync, GET /api/admin/jobs). 56 tests passing.

Phase 3 (Widget) — Embeddable chat widget complete. Shadow DOM for style isolation, IIFE bundle via Vite (8.4KB gzipped), auto-init from `<script data-tenant="KEY">` tag. SSE streaming from POST /api/chat/messages with fetch ReadableStream parser. UI: floating bubble with unread badge, chat window (header, scrollable messages, typing indicator, text input with Enter/Shift+Enter), product cards, quick action chips, proactive trigger popup. Markdown rendering (bold, italic, links, lists, code) with XSS protection. localStorage persistence for session/visitor IDs. Responsive (full-screen on mobile), dark mode (explicit or auto via prefers-color-scheme), RTL support, prefers-reduced-motion. Theming via CSS custom properties from tenant config. Widget config endpoint (GET /api/widget/config?key=).

Phase 4 (Dashboard) — React admin panel complete. JWT auth with bcrypt password hashing, access + refresh token rotation, requireAuth middleware with role-based access control (owner/admin/member). Admin API module (GET /api/admin/dashboard, /conversations, /conversations/:id, /analytics, /widget-config, PUT /widget-config, /knowledge, /integrations). TenantService CRUD, AnalyticsService with dashboard metrics, chats-over-time, popular keywords, busiest hours aggregations. Dashboard frontend: React 19 + TanStack Query + Tailwind CSS v4 + Recharts. 8 pages: Login (email/password/tenant), Dashboard home (metrics cards with trend indicators), Conversations (paginated list + full transcript view), Knowledge Base (CRUD + sync + status badges), Widget Config (live preview + color picker + quick actions editor), Analytics (line charts, bar charts, keyword cloud), Settings (tenant info, API key management), Integrations (WooCommerce connect form, WhatsApp/Email placeholders). Axios client with JWT interceptor and auto-refresh on 401. Sidebar layout with responsive mobile hamburger menu. RefreshToken model added to Prisma schema. 100 server tests + 68 widget tests passing.

Phase 5 (Smart Features) — Six smart features implemented. (1) Product Recommendation Engine: chat service detects product intent from user messages, runs ProductSearchService in parallel with RAG, returns top 3 product matches as SSE `products` chunk with product cards, includes product context in system prompt for LLM comparison advice. (2) Smart FAQ Understanding: enhanced system prompt understands colloquial queries ("COD" = cash on delivery, "pay when it arrives", EMI, returns), maps informal language to knowledge base answers, combines shipping policy + location for contextual responses. (3) Lead Capture: Lead model in Prisma, captures email/name/phone from chat messages (regex detection) or via POST /api/chat/leads endpoint, deduplicates by email+tenant, pushes to configurable webhook (Google Sheets, CRM), LeadService with list/capture methods, GET /api/admin/leads endpoint. (4) Human Handoff: detects explicit handoff requests ("talk to a human", "speak to someone"), tracks uncertain responses per conversation (metadata.uncertain flag), auto-triggers handoff after 2 failed attempts with WhatsApp contact info, marks conversation metadata.needsHuman=true, sends needsHandoff flag in SSE done event. (5) Analytics Aggregation: BullMQ scheduled job (daily at 00:05 UTC) per tenant, computes total_chats, unique_visitors, avg_messages_per_chat, avg_response_time_ms, top_questions, product_mentions, resolution_rate, peak_hours, total_leads, handoff_count, stores in analytics_daily table (upsert by tenant+date), GET /api/admin/analytics returns aggregated data, triggerAnalyticsAggregation for manual runs. (6) Multi-Language: system prompt instructs LLM to respond in user's language (English, Hindi, Hinglish), understands Hindi queries ("Kya COD available hai?"). New Prisma models: Lead, AnalyticsDaily. New core types: Lead, AnalyticsDaily. 119 server tests + 68 widget tests passing.

Phase 6 (White-Label Multi-Tenant) — Production-ready multi-tenant system. (1) API Key System: separate ApiKey model with publishable (pk_) and secret (sk_) keys, SHA-256 hashed storage, key rotation and revocation support, lastUsedAt tracking. Security fix: tenant-resolver and widget controller now use hash-based lookup with backward-compatible fallback for legacy cf_ keys. (2) RBAC Enforcement: requireRole middleware now applied to all admin routes (owner/admin only), tenant CRUD routes (owner only for create/delete), widget config writes (owner only). Convenience middleware: requireOwnerOrAbove, requireAdminOrAbove. (3) Tenant Onboarding: single POST /api/admin/onboard endpoint creates tenant + pk_/sk_ keys + admin user (owner role) + returns embed script. Auto-generates password if not provided. API key management endpoints: GET/POST /api/admin/api-keys, DELETE /api/admin/api-keys/:id, POST /api/admin/api-keys/:id/rotate. (4) Platform Adapters: ShopifyAdapter stub (all methods throw NotImplementedError with 501 status), CustomAdapter (reads products from KnowledgeDocument table), createPlatformAdapter factory for runtime adapter selection. (5) Usage Tracking: per-tenant message/token counters in Redis (HINCRBY), hourly flush to TenantUsage table via BullMQ worker, GET /api/admin/usage endpoint returns history + realtime data. ChatService tracks usage after each assistant response. (6) Widget White-Label: botName and companyName configurable per tenant in widget config, widget header uses botName. No ChatForge branding visible to end users. New Prisma models: ApiKey, TenantUsage. Tenant.apiKey made optional for new tenants. 162 server tests + 68 widget tests passing.

Phase 7 (Architecture Review) — Comprehensive codebase review and hardening across 5 waves. (1) P0 Security: tenant CRUD ownership checks, integration sync auth, SSRF validation via url-guard utility, rate limiting by IP, requireSecretKey middleware, widget config Zod validation, error handler sanitization. (2) Foundations: AppError class, getAuthUser/getTenantId request-context helpers, validateOutboundUrl SSRF guard, HNSW vector index, composite database indexes, refresh token hashing migration. (3) Performance + Security Hardening: batch vector upserts, Redis tenant config cache, parallel RAG pipeline steps, concurrent WooCommerce fetching with p-limit, atomic Lua rate limiter, SHA-256 refresh tokens, legacy cf_ key migration. (4) Code Quality: replaced ad-hoc error patterns with AppError, replaced req.user! with getAuthUser(), replaced res.locals casts with getTenantId(), extracted stop-words and keyword utils to @chatforge/core, removed dead code (jobs/, shim files), WidgetService extraction, dashboard Vite manualChunks, SQL-based analytics aggregation. (5) Documentation + Ops: root and per-package READMEs, .env.example, CLAUDE.md updates, JSDoc on public APIs, SIGTERM graceful shutdown, SSE heartbeat, /healthz endpoint, Prisma connection pool config.

Phase 8 (Bulletproof Lead Generation) — End-to-end rewrite of the lead pipeline to eliminate silent data loss and deliver deterministic, replayable lead reconstruction. Ships six commits across five phases. (0) Hotfix telemetry: `lead.catalog_miss` pino warn + `scripts/backfill-oos-tags.ts`. (1) Authoritative `products` table — structured catalog data lives in its own Prisma model, divorced from RAG chunks. `productSearchService` now uses vector chunks only for ranking and reads all structured fields (price, stockStatus, stockQuantity, url, …) from the catalog row. Canonical product header (`[{name} | ₹{price} | {stockStatus} | {url}]`) prepended into LLM context so OOS state is no longer a chunk lottery. `scripts/backfill-products.ts`. (2) Deterministic `LeadScorer`: additive weights (email 15, phone 20, name 5, org 20, wcCustomer 25, bulkInquiry 15, quantityBulk 10, oosWithContact 20, productInterest 5×cap 15, handoff 20, exitIntent 5) + multipliers (llmConfidence='low' ×0.85, staleAgeDays>30 ×0.5). Priority ladder 0-19 low, 20-49 normal, 50-69 high, 70+ urgent (recalibrated 2026-05-24 from the old 80/60 ladder + ×0.7 multiplier + oosWithContact 15 — the 30-day prod review found the old ladder structurally unreachable: 205 leads, 0 urgent / 1 high; see commit 9768aeb). `score`+`scoreBreakdown` columns on Lead; dashboard sorts by score desc, filters ≥50 (high+), tooltip shows breakdown. (3) Signals + reducer: every turn emits typed `LeadSignal` rows (llm/regex/catalog/identity/meta, confidence 1.0/0.9/0.7/0.4/0.8); `LeadReducer.rebuild(conversationId)` reconciles by max confidence with turn-desc tie-break; `intent_oos` requires AND-gate (non-catalog source AND catalog confirmation). `LeadAuditLog` records every rebuild. `src/scripts/lead-reducer-rebuild-all.ts` replays historical conversations (compiled into dist for prod runs). (4) Observability: 50 hand-labeled golden-set fixtures (9 categories) drive the full pipeline in-memory on every `pnpm test`. Shadow extractor records LLM/regex disagreements in `lead_signal_mismatches` (field + resolvedTo). Admin review queue (`GET /api/admin/leads/review`, `PATCH /api/admin/leads/:id/review` with approve/edit/reject + audit log) and `LeadReviewPage` dashboard. Webhook lifecycle state machine (none→queued→delivered | failed_retrying→dead), retry count, last error, `Idempotency-Key: lead-{id}-{retry}` header. `GET /api/admin/lead-mismatches`. (5) Hardening: per-tenant country codes (`toE164(raw, countryCode)` + `tenant.config.defaultCountryCode`), per-tenant scoring weights (`tenant.config.scoringWeights`), lead decay worker (daily 03:00 UTC — stale leads recomputed with 0.5× multiplier; `lastActivityAt` NOT reset), webhook dead-letter email to tenant owner via existing `sendEmail`, full Prometheus metric surface (`lead_captured_total`, `lead_signal_emitted_total`, `lead_reducer_rebuild_duration_seconds`, `lead_webhook_delivery_duration_seconds{outcome}`, `lead_webhook_dead_total`, `lead_catalog_miss_total`, `lead_signal_mismatch_total{field}` — no leadId labels), removal of `LEAD_REDUCER_ENABLED` feature flag + legacy direct-capture branch. New Prisma models: Product, LeadSignal, LeadAuditLog, LeadSignalMismatch. New columns on Lead: `score`, `scoreBreakdown`, `reviewed`, `webhookStatus`, `webhookRetryCount`, `webhookLastError`, `webhookLastAttemptAt`, `lastActivityAt`. Webhook payload now includes `score` and `scoreBreakdown`. 680 server tests passing (golden-set adds 52).
