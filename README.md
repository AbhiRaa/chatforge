# ChatForge

White-label AI chatbot SaaS for e-commerce. Each tenant gets their own chatbot trained on their product catalog, FAQs, and policies. Supports WooCommerce out of the box with an adapter pattern for adding new platforms.

## Architecture

```
Client Browser
    |
    v
Widget (IIFE <script> tag)
    |
    v (HTTPS)
Express API Server
    |
    +---> LLM Provider (OpenAI / Anthropic)
    +---> PostgreSQL + pgvector (data + embeddings)
    +---> Redis (cache, rate limiting, SSE pub/sub)
    +---> BullMQ (background jobs: product sync, analytics)
```

Monorepo with pnpm workspaces + Turborepo:

| Package | Description |
|---------|-------------|
| `packages/core` | Shared types, constants, utilities |
| `packages/server` | Node.js + Express + TypeScript backend |
| `packages/widget` | Embeddable vanilla JS chat widget (IIFE bundle) |
| `packages/dashboard` | React admin panel |

## Quick Start

```bash
git clone <repo-url> chatforge
cd chatforge
pnpm install
cp .env.example .env          # fill in required values
pnpm db:migrate               # run database migrations (inside packages/server)
pnpm db:seed                  # seed development data (inside packages/server)
pnpm dev                      # start all packages in dev mode
```

The server runs on `http://localhost:3000`, the dashboard on `http://localhost:5173`.

## Tech Stack

| Component | Technology |
|-----------|-----------|
| Runtime | Node.js 20+ / TypeScript 5.x (strict mode) |
| API | Express with Zod validation |
| Database | PostgreSQL 16 via Prisma ORM |
| Cache | Redis 7 (sessions, rate limiting, pub/sub) |
| Queue | BullMQ for background jobs |
| LLM | OpenAI GPT-4o-mini (primary), Anthropic Claude (adapter) |
| Embeddings | OpenAI text-embedding-3-small |
| Vector Store | pgvector on PostgreSQL (HNSW index) |
| Widget | Vanilla TypeScript, single IIFE file |
| Dashboard | React 19 + TanStack Query + Tailwind CSS v4 |

## Multi-Tenant

Every tenant is isolated: separate API keys, widget config, knowledge base, and analytics. Tenant context is resolved from the API key on every request and all database queries are scoped by `tenant_id`.

## Package READMEs

- [packages/core](packages/core/README.md)
- [packages/server](packages/server/README.md)
- [packages/widget](packages/widget/README.md)
- [packages/dashboard](packages/dashboard/README.md)

## Development Commands

```bash
pnpm dev          # start all packages in dev mode
pnpm build        # build all packages
pnpm test         # run all tests
pnpm lint         # lint all packages
pnpm typecheck    # type-check all packages
pnpm format       # format with Prettier
pnpm clean        # remove dist directories
```

See [.env.example](.env.example) for required environment variables.
