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
- Dashboard: React 18 + TanStack Query + Tailwind CSS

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
- `pnpm dev:server` — start only the server
- `pnpm dev:widget` — start widget dev server with HMR
- `pnpm dev:dashboard` — start dashboard dev server
- `pnpm build` — build all packages
- `pnpm test` — run all tests
- `pnpm test:server` — run server tests only
- `pnpm lint` — lint all packages
- `pnpm db:migrate` — run Prisma migrations
- `pnpm db:seed` — seed development data
- `pnpm db:studio` — open Prisma Studio

## Environment Variables (see .env.example)

- DATABASE_URL — PostgreSQL connection string
- REDIS_URL — Redis connection string
- OPENAI_API_KEY — for LLM + embeddings
- JWT_SECRET — for dashboard auth
- ENCRYPTION_KEY — for tenant API key encryption

## Current Status

Phase 1 — RAG chat pipeline implemented. LLM adapters (OpenAI + Anthropic), embedding service with chunking, pgvector store, knowledge indexing/retrieval, chat with SSE streaming, tenant resolver middleware, Redis rate limiting.

Phase 2 (WooCommerce) — Platform integration module complete. PlatformAdapter interface, WooCommerce REST API v3 adapter (products, categories, orders, pagination, retry with exponential backoff), Shiprocket adapter for shipment tracking, BullMQ product sync job (6-hour schedule, content hash diffing, re-embed only changed), order tracking in chat (intent detection, WooCommerce + Shiprocket lookup, formatted responses), integration API endpoints (POST /api/integration/sync, GET /api/admin/jobs). 56 tests passing.

Phase 3 (Widget) — Embeddable chat widget complete. Shadow DOM for style isolation, IIFE bundle via Vite (8.4KB gzipped), auto-init from `<script data-tenant="KEY">` tag. SSE streaming from POST /api/chat/messages with fetch ReadableStream parser. UI: floating bubble with unread badge, chat window (header, scrollable messages, typing indicator, text input with Enter/Shift+Enter), product cards, quick action chips, proactive trigger popup. Markdown rendering (bold, italic, links, lists, code) with XSS protection. localStorage persistence for session/visitor IDs. Responsive (full-screen on mobile), dark mode (explicit or auto via prefers-color-scheme), RTL support, prefers-reduced-motion. Theming via CSS custom properties from tenant config. Widget config endpoint (GET /api/widget/config?key=).

Phase 4 (Dashboard) — React admin panel complete. JWT auth with bcrypt password hashing, access + refresh token rotation, requireAuth middleware with role-based access control (owner/admin/member). Admin API module (GET /api/admin/dashboard, /conversations, /conversations/:id, /analytics, /widget-config, PUT /widget-config, /knowledge, /integrations). TenantService CRUD, AnalyticsService with dashboard metrics, chats-over-time, popular keywords, busiest hours aggregations. Dashboard frontend: React 18 + TanStack Query + Tailwind CSS v4 + Recharts. 8 pages: Login (email/password/tenant), Dashboard home (metrics cards with trend indicators), Conversations (paginated list + full transcript view), Knowledge Base (CRUD + sync + status badges), Widget Config (live preview + color picker + quick actions editor), Analytics (line charts, bar charts, keyword cloud), Settings (tenant info, API key management), Integrations (WooCommerce connect form, WhatsApp/Email placeholders). Axios client with JWT interceptor and auto-refresh on 401. Sidebar layout with responsive mobile hamburger menu. RefreshToken model added to Prisma schema. 100 server tests + 68 widget tests passing.

Phase 5 (Smart Features) — Six smart features implemented. (1) Product Recommendation Engine: chat service detects product intent from user messages, runs ProductSearchService in parallel with RAG, returns top 3 product matches as SSE `products` chunk with product cards, includes product context in system prompt for LLM comparison advice. (2) Smart FAQ Understanding: enhanced system prompt understands colloquial queries ("COD" = cash on delivery, "pay when it arrives", EMI, returns), maps informal language to knowledge base answers, combines shipping policy + location for contextual responses. (3) Lead Capture: Lead model in Prisma, captures email/name/phone from chat messages (regex detection) or via POST /api/chat/leads endpoint, deduplicates by email+tenant, pushes to configurable webhook (Google Sheets, CRM), LeadService with list/capture methods, GET /api/admin/leads endpoint. (4) Human Handoff: detects explicit handoff requests ("talk to a human", "speak to someone"), tracks uncertain responses per conversation (metadata.uncertain flag), auto-triggers handoff after 2 failed attempts with WhatsApp contact info, marks conversation metadata.needsHuman=true, sends needsHandoff flag in SSE done event. (5) Analytics Aggregation: BullMQ scheduled job (daily at 00:05 UTC) per tenant, computes total_chats, unique_visitors, avg_messages_per_chat, avg_response_time_ms, top_questions, product_mentions, resolution_rate, peak_hours, total_leads, handoff_count, stores in analytics_daily table (upsert by tenant+date), GET /api/admin/analytics returns aggregated data, triggerAnalyticsAggregation for manual runs. (6) Multi-Language: system prompt instructs LLM to respond in user's language (English, Hindi, Hinglish), understands Hindi queries ("Kya COD available hai?"). New Prisma models: Lead, AnalyticsDaily. New core types: Lead, AnalyticsDaily. 119 server tests + 68 widget tests passing.

Phase 6 (White-Label Multi-Tenant) — Production-ready multi-tenant system. (1) API Key System: separate ApiKey model with publishable (pk_) and secret (sk_) keys, SHA-256 hashed storage, key rotation and revocation support, lastUsedAt tracking. Security fix: tenant-resolver and widget controller now use hash-based lookup with backward-compatible fallback for legacy cf_ keys. (2) RBAC Enforcement: requireRole middleware now applied to all admin routes (owner/admin only), tenant CRUD routes (owner only for create/delete), widget config writes (owner only). Convenience middleware: requireOwnerOrAbove, requireAdminOrAbove. (3) Tenant Onboarding: single POST /api/admin/onboard endpoint creates tenant + pk_/sk_ keys + admin user (owner role) + returns embed script. Auto-generates password if not provided. API key management endpoints: GET/POST /api/admin/api-keys, DELETE /api/admin/api-keys/:id, POST /api/admin/api-keys/:id/rotate. (4) Platform Adapters: ShopifyAdapter stub (all methods throw NotImplementedError with 501 status), CustomAdapter (reads products from KnowledgeDocument table), createPlatformAdapter factory for runtime adapter selection. (5) Usage Tracking: per-tenant message/token counters in Redis (HINCRBY), hourly flush to TenantUsage table via BullMQ worker, GET /api/admin/usage endpoint returns history + realtime data. ChatService tracks usage after each assistant response. (6) Widget White-Label: botName and companyName configurable per tenant in widget config, widget header uses botName. No ChatForge branding visible to end users. New Prisma models: ApiKey, TenantUsage. Tenant.apiKey made optional for new tenants. 162 server tests + 68 widget tests passing.
