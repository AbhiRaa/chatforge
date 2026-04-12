# @chatforge/server

Node.js + Express + TypeScript backend for ChatForge.

## Module Structure

Each feature is a module in `src/modules/` following the pattern:

```
module/
  module.controller.ts   # Route handlers (req/res)
  module.service.ts      # Business logic
  module.schema.ts       # Zod validation schemas
  module.routes.ts       # Express router
```

### Modules

| Module | Description |
|--------|-------------|
| `auth` | JWT authentication, bcrypt passwords, refresh token rotation |
| `chat` | SSE streaming chat, RAG pipeline, product recommendations, lead capture |
| `knowledge` | Knowledge base CRUD, document chunking, embedding, vector search |
| `integration` | Platform adapters (WooCommerce, Shopify stub, Custom), product sync jobs |
| `tenant` | Tenant CRUD, config management |
| `admin` | Dashboard API (metrics, conversations, analytics, widget config) |
| `analytics` | Analytics aggregation (daily job via BullMQ) |
| `api-key` | API key generation (pk\_/sk\_), rotation, revocation |
| `lead` | Lead capture and webhook push |
| `onboarding` | Single-endpoint tenant onboarding (tenant + keys + admin user) |
| `usage` | Per-tenant message/token usage tracking (Redis + PostgreSQL) |
| `widget` | Widget config endpoint, tenant-scoped |

## Key Patterns

- **Controller -> Service -> Prisma**: Controllers handle HTTP, services contain logic, Prisma handles persistence.
- **LLM Adapter**: `src/lib/llm/` defines a `LLMProvider` interface. `OpenAIProvider` and `AnthropicProvider` implement it. Configured via `LLM_PROVIDER` env var.
- **Platform Adapter**: `src/modules/integration/` defines a `PlatformAdapter` interface. `WooCommerceAdapter` implements it. `createPlatformAdapter()` factory selects at runtime.
- **Tenant Scoping**: `tenant-resolver` middleware extracts `tenantId` from API key and injects into `res.locals`. All queries filter by `tenantId`.
- **Error Handling**: `AppError` class for operational errors. Centralized error handler middleware returns structured JSON.
- **Request Helpers**: `getAuthUser(req)` and `getTenantId(res)` provide typed access to request context.

## Chat Request Flow (RAG Pipeline)

End-to-end trace of what happens when a visitor types a message (e.g. *"Do you have stethoscopes?"*) in the embedded widget.

```
Widget (browser)
  │  POST /api/chat/messages { message, visitorId, sessionId }
  │  x-api-key: pk_...
  ▼
tenant-resolver middleware
  │  - SHA-256 hash the key
  │  - Redis cache lookup → fall back to ApiKey table
  │  - Injects tenantId + tenant into res.locals
  ▼
rate-limiter middleware (Lua script, 1 Redis RTT)
  │  - 60 req/min per IP by default
  ▼
ChatController.sendMessage → ChatService.sendMessageStream(tenantId, message)
  │
  ├─ (a) Embed the user query once via OpenAI text-embedding-3-small
  │      → Float32Array[1536]
  │
  ├─ (b) Run the retrieval steps in parallel (Promise.all):
  │
  │     ┌─ VectorStore.search (knowledge chunks for LLM context)
  │     │    SELECT content, metadata, 1 - (embedding <=> $queryVec) AS similarity
  │     │    FROM knowledge_chunks
  │     │    WHERE tenant_id = $tenantId          -- strict tenant isolation
  │     │    ORDER BY embedding <=> $queryVec     -- pgvector cosine distance
  │     │    LIMIT 5
  │     │  Uses HNSW index knowledge_chunks_embedding_hnsw_idx
  │     │  (vector_cosine_ops, m=16, ef_construction=64) for sub-ms search.
  │     │
  │     └─ ProductSearchService (only if the message looks product-y)
  │          Same vector search, but joined back to knowledge_documents
  │          WHERE type = 'PRODUCT' → returns the top 3 as structured cards.
  │
  ├─ (c) Build the LLM prompt:
  │      [SYSTEM] base prompt ("You are a helpful assistant for {tenant.name}…")
  │      [SYSTEM] "Relevant context:\n<chunk1>\n<chunk2>\n<chunk3>…"
  │      [SYSTEM] (if products found) compact product catalog for comparison
  │      [USER]   original message
  │
  ├─ (d) Stream from the configured LLM provider (OpenAI gpt-4o-mini by default):
  │        for await (const delta of provider.stream(messages)) {
  │          res.write(`data: ${JSON.stringify({ token: delta })}\n\n`);
  │        }
  │
  ├─ (e) Side effects as the stream finishes:
  │        - Persist Conversation + Message rows
  │        - Detect lead info (regex email/phone) → Lead table
  │        - Detect handoff intent → conversation.metadata.needsHuman = true
  │        - HINCRBY per-tenant message/token counters in Redis
  │
  └─ (f) SSE terminal event:
          data: { done: true, conversationId, needsHandoff, products }
```

**Storage layout the retrieval hits:**

| Table | Role |
|---|---|
| `knowledge_documents` | 1 row per product/FAQ/policy (plain-text `content` column built by `productToDocument()`) |
| `knowledge_chunks` | Chunked text + `embedding vector(1536)` — the HNSW index lives here |

**Tenant isolation is structural, not advisory.** Every retrieval query filters by `tenant_id` at the SQL level, so cross-tenant leakage is impossible even if a bug in upstream code passes the wrong chunk IDs.

**Incremental sync:** the BullMQ product-sync worker re-fetches the WooCommerce catalog every 6 hours, SHA-256 hashes each flattened document, and only re-embeds products whose `contentHash` changed (`sync.service.ts:56`). Unchanged products skip the embedding cost entirely.

**Non-product knowledge (pages, policies, payment, shipping, settings, categories)** is pulled by a separate `content-sync` worker on two cadences so the chatbot can answer policy/FAQ questions, not just product questions:

| Cadence | Cron | Sources | DocumentType |
|---|---|---|---|
| Daily | `0 2 * * *` | WordPress `/wp-json/wp/v2/pages` (all published pages, one doc each) | `FAQ` / `POLICY` / `CUSTOM` (inferred from slug) |
| Daily | `0 2 * * *` | `/payment_gateways` — combined into one "Payment Methods" doc | `FAQ` |
| Daily | `0 2 * * *` | `/shipping/zones` + `/locations` + `/methods` — one "Shipping Policy" doc | `POLICY` |
| Daily | `0 2 * * *` | `/settings/general` — one "Store Information" doc (address, currency, tax) | `CUSTOM` |
| Weekly | `0 3 * * 0` | `/products/categories` (non-empty descriptions only) — one doc per category | `CUSTOM` |

Distinct `sourceId` prefixes let content-sync diff its own docs without touching product-sync docs: `wp_page_{id}`, `wc_payment_gateways`, `wc_shipping`, `wc_settings`, `wc_category_{id}`. Same SHA-256 `contentHash` pattern — unchanged content skips the embed round-trip. See `content-sync.service.ts` and `content-sync.worker.ts`.

## Development

```bash
pnpm dev          # start with tsx watch
pnpm test         # run Vitest tests
pnpm test:watch   # watch mode
pnpm typecheck    # type-check without emit
pnpm db:migrate   # run Prisma migrations
pnpm db:generate  # regenerate Prisma client
pnpm db:studio    # open Prisma Studio
```

## API Overview

All endpoints are prefixed with `/api`.

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/chat/messages` | API key | Send message, SSE streaming response |
| POST | `/api/chat/leads` | API key | Capture lead from chat |
| GET | `/api/widget/config` | API key (query) | Widget configuration |
| POST | `/api/auth/login` | None | JWT login |
| POST | `/api/auth/refresh` | Refresh token | Rotate tokens |
| GET | `/api/admin/dashboard` | JWT | Dashboard metrics |
| GET | `/api/admin/conversations` | JWT | Conversation list |
| GET | `/api/admin/analytics` | JWT | Analytics data |
| GET/PUT | `/api/admin/widget-config` | JWT | Widget config CRUD |
| GET/POST | `/api/admin/knowledge` | JWT | Knowledge base CRUD |
| GET | `/api/admin/leads` | JWT | Lead list |
| GET | `/api/admin/usage` | JWT | Usage history |
| POST | `/api/admin/onboard` | JWT (owner) | Onboard new tenant |
| GET/POST | `/api/admin/api-keys` | JWT | API key management |
| POST | `/api/integration/sync` | JWT | Trigger product sync |
| POST | `/api/integration/content-sync` | JWT | Trigger content sync (`{ cadence: 'daily' \| 'weekly' }`) |
| GET | `/healthz` | None | Health check |
