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
| GET | `/healthz` | None | Health check |
