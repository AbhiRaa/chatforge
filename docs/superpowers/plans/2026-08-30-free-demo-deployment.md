# Free Demo Deployment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up a second, free, publicly reachable ChatForge deployment — separate from the real production system (Contabo VPS, tenant `surgicalshoppe.co.in`) — seeded with a synthetic demo tenant, for portfolio/interview demos.

**Architecture:** Render's free Docker Web Service replaces the existing Caddy+server+Postgres+Redis docker-compose stack with a single container (the existing multi-stage `Dockerfile`, unchanged image, no Caddy). Postgres+pgvector moves to Neon (serverless, autosuspend/auto-resume). Redis/BullMQ moves to Upstash (real Redis TCP protocol, not REST). Because there's no Caddy in front of this deployment, Express itself must serve the widget and dashboard static builds directly — that's the one functionally-required code change; everything else is config/wiring.

**Tech Stack:** Render (Docker Web Service, free plan), Neon (Postgres 16 + pgvector, free plan), Upstash (Redis, free plan) — no new application dependencies.

**Spec:** This plan's spec is the research synthesized in-conversation (three parallel research agents covering Render/HF Spaces feasibility, Upstash+BullMQ compatibility, and Neon/Supabase pgvector hosting), cross-checked against the actual repo (`Dockerfile`, `scripts/entrypoint.sh`, `caddy/Caddyfile`, `packages/server/src/app.ts`, `packages/server/src/config/env.ts`, `packages/server/src/lib/queue/index.ts`, `packages/server/src/scripts/create-admin.ts`, `packages/server/src/modules/onboarding/`, `packages/server/src/modules/api-key/api-key.schema.ts`). No separate spec doc exists — this plan carries its own grounding inline.

## Portability note (added 2026-08-30, after user review)

Tasks 1 and 2 are safe to keep regardless of hosting target: Task 1 (Express serving widget/dashboard) is inert wherever Caddy already intercepts those routes (e.g. a future VPS deploy); Task 2 (BullMQ Redis connection fix) is a genuine correctness fix, not a demo-only hack. Task 3 (`directUrl` in `schema.prisma`) is the one with real footprint if this ever moves to a VPS: that environment's `.env` would need a `DIRECT_URL` value too (safe to set identical to `DATABASE_URL` there, since a self-hosted Postgres has no pooler to route around). No other task in this plan has VPS migration cost — Tasks 4-8 are entirely free-tier-specific infra provisioning that a VPS path would simply not need.

**This plan was written assuming a genuinely free deployment was the goal. On reflection (see conversation 2026-08-30), a cheap Contabo VPS — reusing the existing `docker-compose.prod.yml` / `Caddyfile` / `deploy.yml` from the original production deploy, zero code changes, no cold starts — may be the better fit for a demo/portfolio use case where first-impression reliability matters. That path is not detailed in this plan; it would just be a re-run of `docs/deployment/test-prod-post-mortem.md`'s checklist against a fresh VPS with a synthetic tenant instead of a real one.**

## Global Constraints

- This is a **separate** deployment from production. Never touch the Contabo VPS, `chat.abhira.dev`, or the `surgicalshoppe` tenant while doing this work.
- Render free Web Service: 750 instance-hours/month, 512MB RAM, spins down after 15 min with no inbound HTTP traffic, ~1 min cold start on next request, only SMTP ports (25/465/587) are blocked outbound — Postgres/Redis egress is unrestricted. Docker deploy needs no paid plan. Custom domains are supported free (not needed for this demo). Persistent disk is NOT available free — irrelevant here since nothing needs to survive a restart beyond what's already rebuilt from the image or stored in Neon/Upstash.
- Neon free tier: pgvector + HNSW supported out of the box. Autosuspends after 5 min idle, auto-resumes on next query with no manual action (~300ms–2s cold start). Needs a pooled (`-pooler` host) connection string for the app and a direct (non-pooled) one for `prisma migrate deploy`.
- Upstash free tier: real Redis TCP protocol (ioredis/BullMQ work unchanged), 500K commands/month, default eviction policy already satisfies BullMQ's `noeviction` requirement (no config needed). BullMQ requires `maxRetriesPerRequest: null` on the connection.
- **Accepted limitation, not fixed by this plan:** BullMQ's 6 in-process schedulers (product sync, content sync, analytics aggregation, usage flush, lead decay, tenant purge) will not fire reliably once the Render container sleeps — sleep kills every in-process timer, independent of Upstash quota. This is fine for a synthetic demo tenant with no real WooCommerce catalog or real leads to process. Out of scope: rebuilding these as externally-triggered cron jobs.
- **Accepted limitation:** Render's SSE proxy behavior is undocumented (unlike the documented `flush_interval -1` requirement Caddy needed in production). Task 8 live-verifies streaming actually works token-by-token rather than assuming it.

---

### Task 1: Serve widget + dashboard static builds directly from Express

**Files:**
- Create: `packages/server/src/lib/static-assets.ts`
- Create: `packages/server/src/lib/__tests__/static-assets.test.ts`
- Modify: `packages/server/src/app.ts` (mount after all `/api/*` routers, before `app.use(errorHandler)`)

**Interfaces:**
- Produces: `mountStaticAssets(app: Express, paths?: StaticAssetPaths): void` and `defaultStaticAssetPaths(): StaticAssetPaths` — both exported from `packages/server/src/lib/static-assets.ts`.

In production today, Caddy serves `/widget.js` and `/dev.html` from `/srv/widget`, and falls through to the dashboard SPA (`try_files {path} /index.html`) for everything else (see `caddy/Caddyfile`). Render only runs the one container built from `Dockerfile` — there's no Caddy — so Express has to reproduce that same routing itself, reading directly from `packages/widget/dist`, `packages/widget/dev.html`, and `packages/dashboard/dist` (all already present in the image per `Dockerfile`'s runner stage).

- [ ] **Step 1: Write the failing test**

```typescript
// packages/server/src/lib/__tests__/static-assets.test.ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { mountStaticAssets, type StaticAssetPaths } from '../static-assets.js';

describe('mountStaticAssets', () => {
  let tmpDir: string;
  let paths: StaticAssetPaths;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chatforge-static-'));
    const widgetDistDir = path.join(tmpDir, 'widget-dist');
    const dashboardDistDir = path.join(tmpDir, 'dashboard-dist');
    fs.mkdirSync(widgetDistDir, { recursive: true });
    fs.mkdirSync(dashboardDistDir, { recursive: true });
    fs.writeFileSync(path.join(widgetDistDir, 'widget.js'), 'console.log("widget");');
    const widgetDevHtmlPath = path.join(tmpDir, 'dev.html');
    fs.writeFileSync(widgetDevHtmlPath, '<html>dev</html>');
    fs.writeFileSync(path.join(dashboardDistDir, 'index.html'), '<html>dashboard</html>');
    paths = { widgetDistDir, widgetDevHtmlPath, dashboardDistDir };
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('serves widget.js at /widget.js', async () => {
    const app = express();
    mountStaticAssets(app, paths);
    const res = await request(app).get('/widget.js');
    expect(res.status).toBe(200);
    expect(res.text).toContain('console.log("widget")');
  });

  it('serves dev.html at /dev.html', async () => {
    const app = express();
    mountStaticAssets(app, paths);
    const res = await request(app).get('/dev.html');
    expect(res.status).toBe(200);
    expect(res.text).toContain('dev');
  });

  it('falls back to dashboard index.html for unmatched non-API routes (SPA routing)', async () => {
    const app = express();
    mountStaticAssets(app, paths);
    const res = await request(app).get('/some/dashboard/route');
    expect(res.status).toBe(200);
    expect(res.text).toContain('dashboard');
  });

  it('does not swallow unmatched /api/* routes with the dashboard fallback', async () => {
    const app = express();
    app.get('/api/known', (_req, res) => res.json({ ok: true }));
    mountStaticAssets(app, paths);
    const res = await request(app).get('/api/does-not-exist');
    // Falls through past the SPA catch-all to Express's default 404 —
    // must NOT be the dashboard HTML (status 200 + dashboard body).
    expect(res.text).not.toContain('dashboard');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @chatforge/server test static-assets`
Expected: FAIL — `Cannot find module '../static-assets.js'`

- [ ] **Step 3: Write the implementation**

```typescript
// packages/server/src/lib/static-assets.ts
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express } from 'express';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

export interface StaticAssetPaths {
  widgetDistDir: string;
  widgetDevHtmlPath: string;
  dashboardDistDir: string;
}

/**
 * `lib/` sits one level below `src/` (or the compiled `dist/`), which
 * itself sits one level below `packages/server/`, which sits one level
 * below `packages/`. Three `..` from here reaches `packages/`.
 */
export function defaultStaticAssetPaths(): StaticAssetPaths {
  const packagesDir = path.join(moduleDir, '../../..');
  return {
    widgetDistDir: path.join(packagesDir, 'widget/dist'),
    widgetDevHtmlPath: path.join(packagesDir, 'widget/dev.html'),
    dashboardDistDir: path.join(packagesDir, 'dashboard/dist'),
  };
}

/**
 * Serves the widget + dashboard static builds directly from Express,
 * mirroring the URL layout `caddy/Caddyfile` uses in the multi-container
 * prod deploy (/widget.js, /dev.html, dashboard SPA fallback via
 * `try_files {path} /index.html`). Needed for single-container hosts
 * (e.g. Render) that don't run a separate Caddy reverse proxy.
 */
export function mountStaticAssets(app: Express, paths: StaticAssetPaths = defaultStaticAssetPaths()): void {
  app.use(express.static(paths.widgetDistDir));
  app.get('/dev.html', (_req, res) => res.sendFile(paths.widgetDevHtmlPath));
  app.use(express.static(paths.dashboardDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      next();
      return;
    }
    res.sendFile(path.join(paths.dashboardDistDir, 'index.html'));
  });
}
```

Wire it into `app.ts` — add the import near the other local imports, and call it after all `/api/*` routers are mounted, before `app.use(errorHandler)`:

```typescript
// packages/server/src/app.ts — add near other local imports
import { mountStaticAssets } from './lib/static-assets.js';
```

```typescript
// packages/server/src/app.ts — after the last app.use('/api/...') line, before app.use(errorHandler)
  mountStaticAssets(app);

  app.use(errorHandler);
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @chatforge/server test static-assets`
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/lib/static-assets.ts packages/server/src/lib/__tests__/static-assets.test.ts packages/server/src/app.ts
git commit -m "feat(server): serve widget + dashboard static builds directly

Needed for single-container hosts (Render demo) that don't run a
separate Caddy reverse proxy in front of the server."
```

---

### Task 2: Preserve Redis auth/TLS in BullMQ's connection config

**Files:**
- Modify: `packages/server/src/lib/queue/index.ts:15-27`
- Create: `packages/server/src/lib/queue/__tests__/index.test.ts`

**Interfaces:**
- Produces: `parseRedisConnectionUrl(rawUrl: string): BullConnectionOptions` — newly exported from `packages/server/src/lib/queue/index.ts`, used internally by the existing (unexported) `getConnection()`.

`getConnection()` currently does `new URL(env.BULL_REDIS_URL)` and keeps only `hostname` and `port` — it silently drops username, password, and the `rediss:` (TLS) scheme. That's invisible against the local `redis:7-alpine` container (no auth, no TLS), but Upstash requires both a password and TLS. Left as-is, every BullMQ `Queue`/`Worker` would fail to authenticate against Upstash.

- [ ] **Step 1: Write the failing test**

```typescript
// packages/server/src/lib/queue/__tests__/index.test.ts
import { describe, it, expect } from 'vitest';
import { parseRedisConnectionUrl } from '../index.js';

describe('parseRedisConnectionUrl', () => {
  it('parses host and port from a plain redis:// URL', () => {
    const conn = parseRedisConnectionUrl('redis://localhost:6379');
    expect(conn.host).toBe('localhost');
    expect(conn.port).toBe(6379);
    expect(conn.password).toBeUndefined();
    expect(conn.tls).toBeUndefined();
  });

  it('preserves username and password from the URL', () => {
    const conn = parseRedisConnectionUrl('redis://default:supersecret@example.upstash.io:6379');
    expect(conn.username).toBe('default');
    expect(conn.password).toBe('supersecret');
  });

  it('enables TLS for a rediss:// URL', () => {
    const conn = parseRedisConnectionUrl('rediss://default:supersecret@example.upstash.io:6379');
    expect(conn.tls).toEqual({});
  });

  it('always sets maxRetriesPerRequest to null and enableReadyCheck to false (required by BullMQ)', () => {
    const conn = parseRedisConnectionUrl('redis://localhost:6379');
    expect(conn.maxRetriesPerRequest).toBeNull();
    expect(conn.enableReadyCheck).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @chatforge/server test lib/queue`
Expected: FAIL — `parseRedisConnectionUrl` is not exported

- [ ] **Step 3: Write the implementation**

```typescript
// packages/server/src/lib/queue/index.ts — replace lines 15-27
export interface BullConnectionOptions {
  host: string;
  port: number;
  username?: string;
  password?: string;
  tls?: Record<string, never>;
  maxRetriesPerRequest: null;
  enableReadyCheck: boolean;
}

export function parseRedisConnectionUrl(rawUrl: string): BullConnectionOptions {
  const url = new URL(rawUrl);
  return {
    host: url.hostname,
    port: parseInt(url.port, 10) || 6379,
    ...(url.username ? { username: url.username } : {}),
    ...(url.password ? { password: url.password } : {}),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };
}

let connection: BullConnectionOptions | undefined;

function getConnection(): BullConnectionOptions {
  if (!connection) {
    const env = parseEnv();
    connection = parseRedisConnectionUrl(env.BULL_REDIS_URL);
  }
  return connection;
}
```

Leave everything below `getConnection()` (lines 29 onward — `getQueue`, `createWorker`, `defaultJobOptions`, `closeAllQueues`) unchanged; they already consume `getConnection()`'s return value structurally.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @chatforge/server test lib/queue`
Expected: PASS (4 new tests). Also run `pnpm --filter @chatforge/server typecheck` — if BullMQ's `Queue`/`Worker` connection option type doesn't structurally accept this shape, adjust field types to match (e.g. `tls` may need `Record<string, unknown>` instead of `Record<string, never>`) rather than widening with `any`.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/lib/queue/index.ts packages/server/src/lib/queue/__tests__/index.test.ts
git commit -m "fix(server): preserve Redis auth + TLS in BullMQ connection config

getConnection() previously kept only host/port from BULL_REDIS_URL,
silently dropping username/password/TLS. Invisible against the local
unauthenticated redis:7-alpine container; fatal against any Redis
provider that requires auth+TLS (e.g. Upstash)."
```

---

### Task 3: Add a direct (non-pooled) Prisma connection for migrations

**Files:**
- Modify: `packages/server/prisma/schema.prisma:6-10`

Neon's app-facing connection string is a PgBouncer transaction-mode pooler (`-pooler` host) — required for the app at runtime, but incompatible with `prisma migrate deploy`'s session-level operations. Prisma's fix is a second `directUrl` field read only by the CLI, never by the runtime `PrismaClient` (`packages/server/src/config/database.ts`'s `getDatabase()` is unaffected by this change — it only ever reads `DATABASE_URL`).

- [ ] **Step 1: Edit the datasource block**

```prisma
// packages/server/prisma/schema.prisma
datasource db {
  provider   = "postgresql"
  url        = env("DATABASE_URL")
  directUrl  = env("DIRECT_URL")
  extensions = [pgvector(map: "vector")]
}
```

- [ ] **Step 2: Validate the schema**

Run: `pnpm --filter @chatforge/server exec prisma validate`
Expected: `The schema at prisma/schema.prisma is valid 🚀` — this only checks schema syntax, so `DIRECT_URL`/`DATABASE_URL` can be any placeholder values (e.g. `postgresql://u:p@h/db`) in the local shell for this check.

- [ ] **Step 3: Regenerate the Prisma client**

Run: `pnpm --filter @chatforge/server db:generate`
Expected: exits 0, no errors (the `directUrl` field doesn't change the generated client's shape — this just confirms the schema still generates cleanly).

- [ ] **Step 4: Commit**

```bash
git add packages/server/prisma/schema.prisma
git commit -m "chore(server): add directUrl for Prisma Migrate against pooled providers

Neon's app connection string is a PgBouncer pooler, which Prisma
Migrate can't run session-level migration operations through. directUrl
is read only by the CLI; getDatabase() is unaffected."
```

---

### Task 4: Provision Neon Postgres

No code — infra provisioning. Verified with live commands, not unit tests.

- [ ] **Step 1:** Create a free Neon project (neon.tech) in a region near where Render will run (`aws-us-east-1` is Render's most common region; exact Render region isn't guaranteed, so this is best-effort). Name it something like `chatforge-demo`.
- [ ] **Step 2:** In the Neon console, confirm the `vector` extension is available: SQL editor → `CREATE EXTENSION IF NOT EXISTS vector;` → should succeed with no error.
- [ ] **Step 3:** Copy both connection strings from the Neon dashboard:
  - Pooled (has `-pooler` in the hostname) → this becomes `DATABASE_URL`
  - Direct (no `-pooler`) → this becomes `DIRECT_URL`
  - Both need `?sslmode=require` appended if Neon's UI doesn't already include it.
- [ ] **Step 4:** From a local shell, apply the schema against the **direct** URL:

```bash
cd packages/server
DATABASE_URL="<neon-pooled-url>" DIRECT_URL="<neon-direct-url>" npx prisma migrate deploy
```

Expected: all existing migrations apply cleanly to the fresh Neon database, ending with something like `All migrations have been successfully applied.`

- [ ] **Step 5:** Verify the HNSW index exists post-migration:

```bash
DATABASE_URL="<neon-pooled-url>" npx prisma db execute --stdin <<< "SELECT indexname FROM pg_indexes WHERE indexdef ILIKE '%hnsw%';"
```

Expected: at least one row referencing the `KnowledgeChunk` embedding index.

---

### Task 5: Provision Upstash Redis

No code — infra provisioning.

- [ ] **Step 1:** Create a free Upstash Redis database (upstash.com), region near Render (same best-effort `us-east-1`-class choice as Task 4).
- [ ] **Step 2:** From the database details page, copy the **TLS-enabled** connection string (starts `rediss://`, includes `default:<password>@`). This single URL is used for both `REDIS_URL` and `BULL_REDIS_URL` — one Upstash database is enough for both the rate-limiter/cache client and the BullMQ queues at demo scale.
- [ ] **Step 3:** Sanity-check connectivity from a local shell:

```bash
redis-cli -u "rediss://default:<password>@<host>:<port>" PING
```

Expected: `PONG`

- [ ] **Step 4:** Confirm the default eviction policy (should already be non-evicting per Task/Global-Constraints research — this just double-checks the specific instance):

```bash
redis-cli -u "rediss://default:<password>@<host>:<port>" CONFIG GET maxmemory-policy
```

Expected: `noeviction`, or Upstash's documented reject-on-full equivalent — not one of the `*random*`/`*lru*`/`*lfu*` eviction policies.

---

### Task 6: Deploy the server to Render

**Files:**
- Create: `render.yaml`

- [ ] **Step 1: Write the Render Blueprint**

```yaml
# render.yaml
services:
  - type: web
    name: chatforge-demo
    runtime: docker
    dockerfilePath: ./Dockerfile
    dockerContext: .
    plan: free
    healthCheckPath: /healthz
    envVars:
      - key: NODE_ENV
        value: production
      - key: LLM_PROVIDER
        value: openai
      - key: API_BASE_URL
        sync: false
      - key: CORS_ORIGINS
        sync: false
      - key: DATABASE_URL
        sync: false
      - key: DIRECT_URL
        sync: false
      - key: REDIS_URL
        sync: false
      - key: BULL_REDIS_URL
        sync: false
      - key: JWT_SECRET
        generateValue: true
      - key: ENCRYPTION_KEY
        sync: false
      - key: OPENAI_API_KEY
        sync: false
```

`sync: false` means Render prompts for the value in its dashboard instead of storing it in this committed file — required for every secret here. `generateValue: true` lets Render generate `JWT_SECRET` itself (only needs to satisfy the app's `min(16)` check).

- [ ] **Step 2: Generate `ENCRYPTION_KEY` locally**

```bash
openssl rand -base64 32
```

Save the output — this is pasted into Render's dashboard in Step 4, not committed anywhere.

- [ ] **Step 3: Commit the Blueprint**

```bash
git add render.yaml
git commit -m "chore(deploy): add Render Blueprint for the free demo deployment"
```

- [ ] **Step 4: Create the Render service**

In the Render dashboard: New → Blueprint → connect the repo → Render detects `render.yaml`. When prompted for the `sync: false` values, paste:
  - `API_BASE_URL` → `https://chatforge-demo.onrender.com` (or whatever subdomain Render assigns — this may need a second pass once the URL is known, since Render assigns it at creation time)
  - `CORS_ORIGINS` → same URL as `API_BASE_URL`
  - `DATABASE_URL` → Neon pooled URL (Task 4)
  - `DIRECT_URL` → Neon direct URL (Task 4)
  - `REDIS_URL` / `BULL_REDIS_URL` → Upstash `rediss://` URL (Task 5), same value for both
  - `ENCRYPTION_KEY` → the value generated in Step 2
  - `OPENAI_API_KEY` → your OpenAI key (a demo-scoped key with a low spend cap is worth setting up here, since this is a public URL)

- [ ] **Step 5: Watch the first deploy**

In the Render dashboard's Logs tab, confirm the boot sequence from `scripts/entrypoint.sh` completes: `[entrypoint] Running prisma migrate deploy...` → `[entrypoint] Starting server.` → the app's own `ChatForge server listening on port <port>` log line, with no crash loop.

- [ ] **Step 6: Verify externally**

```bash
curl -s https://chatforge-demo.onrender.com/healthz
```

Expected: `{"status":"healthy","db":true,"redis":true}` (first hit after a cold start may take up to ~1 min — Render's free-tier spin-up).

---

### Task 7: Seed a synthetic demo tenant

No real WooCommerce credentials — `platform: CUSTOM` reads products from the `KnowledgeDocument` table, which is exactly what's needed for a demo with no real e-commerce backend.

- [ ] **Step 1: Create the tenant + owner user**

Run locally, pointed at Neon (reuses the same script production bootstrap used — see `docs/deployment/test-prod-post-mortem.md` B2 for why `ADMIN_PLATFORM` matters):

```bash
cd packages/server
DATABASE_URL="<neon-pooled-url>" \
ADMIN_EMAIL="demo@chatforge.dev" \
ADMIN_PASSWORD="<a strong password — generate one, don't reuse anything real>" \
ADMIN_TENANT_SLUG="demo" \
ADMIN_TENANT_NAME="ChatForge Demo" \
ADMIN_NAME="Demo Admin" \
ADMIN_PLATFORM="CUSTOM" \
node dist/scripts/create-admin.js
```

Expected: `Admin created: demo@chatforge.dev (tenant: demo, role: owner)`

- [ ] **Step 2: Log in to get a JWT**

```bash
curl -s -X POST https://chatforge-demo.onrender.com/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@chatforge.dev","password":"<same password>","tenantSlug":"demo"}'
```

Expected: a JSON body containing an `accessToken`. Save it as `$TOKEN` for the next steps.

- [ ] **Step 3: Create a publishable key (for the widget)**

```bash
curl -s -X POST https://chatforge-demo.onrender.com/api/admin/api-keys \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"type":"publishable","label":"demo-widget"}'
```

Expected: JSON containing `"key": "pk_..."`. `allowedOrigins` defaults to `[]`, which — per `docs/chatforge_project_breakdown.md` §4 — bypasses the origin check entirely, so the widget can be embedded from any demo page without pre-registering its origin.

- [ ] **Step 4: Create a secret key (for the dashboard)**

```bash
curl -s -X POST https://chatforge-demo.onrender.com/api/admin/api-keys \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"type":"secret","label":"demo-dashboard"}'
```

Expected: JSON containing `"key": "sk_..."`.

- [ ] **Step 5: Upload a small synthetic knowledge base**

Log into the dashboard (`https://chatforge-demo.onrender.com`, email/password/tenant-slug from Step 1) → Knowledge Base page → add 2-3 short FAQ/policy documents by hand (shipping policy, return policy, a couple of fake products) — enough for the RAG pipeline and product-recommendation flow to have something real to retrieve, without needing a live e-commerce backend.

---

### Task 8: End-to-end verification

- [ ] **Step 1: Static assets**

```bash
curl -sI https://chatforge-demo.onrender.com/widget.js | head -1     # expect: HTTP/2 200
curl -sI https://chatforge-demo.onrender.com/dev.html | head -1      # expect: HTTP/2 200
curl -sI https://chatforge-demo.onrender.com/ | head -1              # expect: HTTP/2 200 (dashboard SPA)
```

- [ ] **Step 2: Widget renders and streams**

Open `https://chatforge-demo.onrender.com/dev.html` in a browser with the `pk_` key from Task 7 wired in (dev.html reads the key from its own config — set it to the demo tenant's publishable key). Confirm: chat bubble renders, sending a message produces a token-by-token streamed reply (not one batched chunk — this is the live check for Render's undocumented SSE proxy behavior flagged in Global Constraints), and the conversation appears in the dashboard's Conversations page afterward.

- [ ] **Step 3: Cold-start behavior**

Leave the deployment untouched for >15 minutes, then repeat Step 1's `/healthz` check. Expected: the first request takes up to ~1 minute (Render spin-up) and includes a brief additional delay for Neon's own autosuspend/resume; the response is still `{"status":"healthy",...}` once it returns — confirms both free tiers recover cleanly from idle without manual intervention.

- [ ] **Step 4: Record the result**

If all three steps pass, the demo is live. If Step 2's streaming check shows batched (not token-by-token) delivery, that confirms the SSE-buffering risk flagged in Global Constraints — the fix would mirror `caddy/Caddyfile`'s `flush_interval -1` pattern, but for Render's proxy (needs its own investigation at that point, out of scope for this plan as written).
