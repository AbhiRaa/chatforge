# Performance Audit

## Critical Issues

### 1. N+1 Query: WooCommerce Variant Fetching in a Loop
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/integration/woocommerce.adapter.ts` lines 212–233

`mapProduct()` is called via `Promise.all(response.data.map((p) => this.mapProduct(p)))` and inside `mapProduct`, for every product with `type === 'variable'` it fires a separate HTTP request to `/products/{id}/variations`. For a catalog of 100 products where 40 are variable types, this issues 40 sequential-ish external API calls after the initial page fetch. Combined with `getAllProducts()` paging through results 100 at a time, a 500-product catalog with 200 variable products will fire 200 external WooCommerce requests just for variations during a single sync run. At 5 req/s rate limit that is 40 seconds of throttled IO before any embedding begins.

**Fix:** Batch-fetch all variations after collecting all product IDs per page, or store variation counts and only fetch variations when the count > 0. More importantly, the WooCommerce REST API supports fetching variations in the paginated products endpoint via `?type=variable` filters — pre-filter the list before calling `mapProduct` and process variation fetches concurrently with a controlled concurrency limiter (e.g. p-limit with concurrency 5).

```typescript
// Instead of sequential Promise.all inside getProducts:
import pLimit from 'p-limit';
const limit = pLimit(5);
const products = await Promise.all(
  response.data.map((p) => limit(() => this.mapProduct(p)))
);
```

---

### 2. N+1 Query: KnowledgeService Chunk Upsert in a Loop
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/knowledge/knowledge.service.ts` lines 61–76

The `ingest` method loops over every chunk and calls `this.vectorStore.upsert()` individually, which executes an individual `INSERT ... ON CONFLICT` SQL statement per chunk. For a product document that splits into 5 chunks, that is 5 round-trips. At 500 products x 5 chunks each, a full sync performs 2,500 individual INSERT statements.

**Fix:** Add a `batchUpsert` method to `VectorStore` that constructs a single parameterized query with multiple value rows, or at minimum batch them in groups of 50:

```sql
INSERT INTO knowledge_chunks (id, document_id, tenant_id, content, metadata, embedding, created_at)
VALUES ($1,$2,$3,$4,$5::jsonb,$6::vector,NOW()), ($7,$8,...), ...
ON CONFLICT (id) DO UPDATE SET content=EXCLUDED.content, ...
```

---

### 3. Missing HNSW Vector Index — Full Table Scans on Every Chat Message
**File:** `/Users/abhinav/Development/chatforge/packages/server/prisma/schema.prisma` and both migration SQL files

The vector similarity search in `vector-store.ts` line 78 uses cosine distance (`<=>`) but there is **no HNSW or IVFFlat index** on the `embedding` column of `knowledge_chunks`. Without an index, every chat message triggers a sequential scan of all embedding vectors for that tenant. pgvector sequential scan time grows linearly with the number of chunks. At 10,000 chunks the query becomes visibly slow (200–500ms); at 100,000 chunks it becomes unacceptable (2–5s+). This is the single biggest production scalability risk.

**Fix:** Add a migration with a tenant-scoped HNSW index:

```sql
CREATE INDEX knowledge_chunks_embedding_hnsw_idx
  ON knowledge_chunks
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
```

For multi-tenant isolation, also consider a partial index per tenant or use the `tenant_id` in the WHERE clause (PostgreSQL will still use the HNSW index with a pre-filter when the selectivity is high enough). The `m=16, ef_construction=64` values are reasonable defaults — increase `ef_construction` to 128 for better recall if accuracy matters more than build time.

---

### 4. `parseEnv()` Called on Every Request in Hot Middleware Paths
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/middleware/auth.ts` line 26, `packages/server/src/middleware/rate-limit.ts` line 9, and 10 other files

`parseEnv()` runs `EnvSchema.parse(process.env)` — a full Zod schema parse — on **every call**. The auth middleware calls it on every authenticated request, and `createRateLimiter` calls it on every rate-limited request. Zod schema parsing is not free; on a loaded server handling 100 req/s this adds unnecessary CPU overhead.

**Fix:** Parse once at startup and cache the result:

```typescript
// config/env.ts
let _env: Env | undefined;
export function parseEnv(): Env {
  if (!_env) _env = EnvSchema.parse(process.env);
  return _env;
}
```

This is a one-line fix with guaranteed correctness since environment variables don't change at runtime.

---

### 5. Usage Flush: Sequential DB Upserts in a Scan Loop
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/usage/usage.service.ts` lines 38–73

The `flushToDatabase` method does a Redis SCAN, then for each key calls `redis.hgetall` (one round-trip), then `db.tenantUsage.upsert` (one DB round-trip), then `redis.del` (another Redis round-trip), all sequentially inside a `for` loop. With 50 tenants this is 150 sequential network round-trips per hourly flush. If any Redis call is slow the entire flush blocks.

**Fix:** Pipeline the Redis reads using `redis.pipeline()`, then batch the DB upserts:

```typescript
// Collect all keys in one SCAN pass, then pipeline hgetall calls
const pipeline = redis.pipeline();
for (const key of keys) pipeline.hgetall(key);
const results = await pipeline.exec();
// Then upsert all at once via Promise.all
await Promise.all(results.map(([_err, data], i) => upsertUsage(keys[i], data)));
```

---

## High Impact Optimizations

### 6. Missing Composite Index: `conversations(tenant_id, started_at)`
**File:** `/Users/abhinav/Development/chatforge/packages/server/prisma/schema.prisma` lines 93–96

The `Conversation` model has separate indexes on `tenant_id` and `visitor_id` but **no composite index on `(tenant_id, started_at)`**. The following queries all filter by `tenant_id` and sort/range on `started_at`:
- `getChatsOverTime` — `WHERE tenant_id=? AND started_at >= ?` (analytics.service.ts line 138)
- `getBusiestHours` — `WHERE tenant_id=? AND started_at >= ?` (analytics.service.ts line 197)
- `processAnalyticsAggregation` — `WHERE tenant_id=? AND started_at BETWEEN ? AND ?` (analytics.worker.ts line 27)
- `getDashboardMetrics` — multiple count queries with `started_at` range filters (analytics.service.ts lines 87–98)

Without the composite index, PostgreSQL must scan all rows for a tenant then filter by date. Add to schema:

```prisma
@@index([tenantId, startedAt])
```

---

### 7. Missing Composite Index: `chat_messages(conversation_id, role, created_at)`
**File:** `/Users/abhinav/Development/chatforge/packages/server/prisma/schema.prisma` line 109

`countFailedAttempts` in `chat.service.ts` (line 527) queries `WHERE conversationId=? AND role='assistant'` with `ORDER BY createdAt DESC LIMIT 5`. The existing index covers `conversation_id` but not the `role` filter or `created_at` ordering. For conversations with many messages, PostgreSQL must fetch all messages for the conversation, apply the role filter, then sort. Add:

```prisma
@@index([conversationId, role, createdAt(sort: Desc)])
```

---

### 8. Missing Index on `AnalyticsEvent(tenant_id, created_at)`
**File:** `/Users/abhinav/Development/chatforge/packages/server/prisma/schema.prisma` line 183

The `analytics_events` table has an index on `tenant_id` alone and a separate index on `event_type`, but the `query` method in `analytics.service.ts` (line 45) filters on `WHERE tenant_id=? AND created_at BETWEEN ? AND ?`. The date range filter requires either a composite index or at minimum the `tenant_id` index followed by a range scan on `created_at`. A composite index on `(tenant_id, created_at)` will make this significantly faster as the table grows:

```prisma
@@index([tenantId, createdAt])
```

---

### 9. `getPopularQuestions` Loads 500 Raw Messages into Application Memory
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/analytics/analytics.service.ts` lines 161–189

This method fetches 500 full message rows from `chat_messages` — a cross-tenant join through `conversation` — just to do in-memory word counting. The query also filters messages through a relation join (`conversation: { tenantId }`) which is not as efficient as a direct join. At scale (500 messages x average 50 chars each = 25KB of content transferred per query), this is wasteful. The analytics worker already does the correct aggregation at write-time; the `getPopularQuestions` on the hot admin dashboard path should read from `analytics_daily.top_questions` instead of scanning raw messages.

**Fix:** Replace the raw message scan with a read from `analytics_daily`:

```typescript
async getPopularQuestions(tenantId: string, limit = 20) {
  const db = getDatabase();
  const recent = await db.analyticsDaily.findMany({
    where: { tenantId },
    orderBy: { date: 'desc' },
    take: 7,
    select: { topQuestions: true },
  });
  // merge and re-rank the pre-aggregated keyword counts
  ...
}
```

---

### 10. Analytics Dashboard Metrics: 6 Parallel DB Queries on Every Load
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/analytics/analytics.service.ts` lines 79–112

`getDashboardMetrics` fires 6 queries in parallel including one that fetches up to 100 full `ChatMessage` rows with their parent `Conversation` join (lines 102–111). This is used only to compute `avgResponseTimeMs`. A better approach is to push this into the daily aggregation job (which already computes `avgResponseTimeMs`) and read from `analytics_daily` instead. The dashboard would then be served from a single fast query.

Additionally, the `recentMessages` computation measures response time as `msg.createdAt - conversation.startedAt`, which is time-to-first-response, not per-message response time. This is semantically incorrect for all conversations after the first exchange.

---

### 11. Tenant Config and Widget Config Are Not Cached
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/widget/widget.controller.ts` and `packages/server/src/middleware/tenant-resolver.ts`

Every single chat message request hits the `tenant-resolver.ts` middleware which does a full DB lookup via `prisma.apiKey.findUnique` then `prisma.apiKey.update` (fire-and-forget). The `widget.controller.ts` does a similar double-lookup. Tenant configuration (name, config JSON, settings JSON) changes extremely rarely — measured in hours or days. These lookups are a perfect Redis cache candidate.

The `widget.controller.ts` correctly sets `Cache-Control: public, max-age=300` on the HTTP response (line 83), but the server-side DB lookup still occurs on every request because the HTTP cache is client-side only.

**Fix:** Cache the tenant record (minus the raw API key) in Redis with a 5-minute TTL after the first lookup, keyed by `tenant:apikey:{hash}`. Invalidate on API key revocation. Estimated reduction: eliminates 2 DB queries per chat message.

---

### 12. Rate Limiter Issues 3 Redis Commands Per Request
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/middleware/rate-limit.ts` lines 15–22

The rate limiter calls `redis.incr`, then conditionally `redis.expire`, then `redis.ttl` — three sequential Redis round-trips per request. This adds 1–3ms of Redis latency to every chat endpoint hit. Use a Lua script or `MULTI/EXEC` pipeline to atomically increment and set TTL in one round-trip:

```typescript
const [count, ttl] = await redis.eval(
  `local c = redis.call('INCR', KEYS[1])
   if c == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
   return {c, redis.call('TTL', KEYS[1])}`,
  1, key, windowSeconds
) as [number, number];
```

---

## Medium Impact Optimizations

### 13. `sendMessageStream` Makes Multiple Sequential DB Calls Before Streaming Starts
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/chat/chat.service.ts` lines 241–435

The streaming path executes these operations sequentially before any token is streamed to the client:
1. `getOrCreateConversation` — up to 2 DB queries (line 248)
2. `db.chatMessage.create` for user message (line 254)
3. `getConversationHistory` — 1 DB query (line 305)
4. `countFailedAttempts` — 1 DB query (line 308)
5. `Promise.all([buildContext, searchProducts])` — embedding API + vector search (lines 312–317)

Steps 3 and 4 could be combined into a single query, and steps 3+4 could be parallelized with step 2 since they don't depend on each other. The user message creation (step 2) does not need to complete before starting the history fetch (step 3).

---

### 14. `getOrCreateConversation` Can Issue 3 Sequential DB Queries
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/chat/chat.service.ts` lines 475–511

When `sessionId` is provided but not found, the method falls through to a second `findFirst` by `visitorId`, then potentially a `create`. In the common case of an ongoing conversation with a known session ID, this is 1 query and fast. But for new visitors (first message, no session) it always performs 2 `findFirst` queries then a `create` — 3 sequential round-trips on the hot path before any AI processing begins.

**Fix:** When no `sessionId` is provided, skip the first query entirely and only query by `visitorId`. When `sessionId` is provided, use `findUnique` (on the primary key) instead of `findFirst` for O(log n) vs O(n) lookup.

---

### 15. `listConversations` in ChatService Is Unbounded
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/chat/chat.service.ts` lines 461–473

`listConversations` has no `take` limit and no pagination. With 10,000 conversations it will transfer all rows from PostgreSQL to Node.js memory. The `AdminService.listConversations` correctly paginates (lines 39–81 of admin.service.ts), but `ChatService.listConversations` does not. This endpoint is exposed via the chat router and should have a hard upper limit.

---

### 16. Analytics Worker Loads All Messages for All Conversations Into Memory
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/analytics/analytics.worker.ts` lines 27–38

The aggregation worker fetches all conversations with all their messages included for an entire day via a single `findMany` with `include: { messages }`. For a busy tenant with 1,000 conversations x 10 messages each, this loads 10,000 message rows into the worker process memory. This will cause memory pressure in the BullMQ worker process.

**Fix:** Use separate aggregation queries (COUNT, AVG) at the database level instead of loading all data into memory. PostgreSQL can compute response times, message counts, and unique visitors without transferring all rows:

```sql
-- Count unique visitors
SELECT COUNT(DISTINCT visitor_id) FROM conversations WHERE tenant_id=? AND started_at BETWEEN ? AND ?

-- Average messages per conversation
SELECT AVG(msg_count) FROM (
  SELECT COUNT(*) as msg_count FROM chat_messages cm
  JOIN conversations c ON c.id = cm.conversation_id
  WHERE c.tenant_id=? AND c.started_at BETWEEN ? AND ?
  GROUP BY c.id
) counts
```

---

### 17. `getChatsOverTime` Loads All Conversation Rows for Date Aggregation
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/analytics/analytics.service.ts` lines 132–158

Fetches all conversation rows for 30 days just to extract the `startedAt` date and count them by day in JavaScript. This should be a SQL `DATE_TRUNC + GROUP BY` query:

```sql
SELECT DATE(started_at) as date, COUNT(*) as count
FROM conversations
WHERE tenant_id = $1 AND started_at >= $2
GROUP BY DATE(started_at)
ORDER BY date ASC
```

Prisma supports this via `groupBy`:

```typescript
const grouped = await db.conversation.groupBy({
  by: ['startedAt'],
  where: { tenantId, startedAt: { gte: startDate } },
  _count: { id: true },
});
```

Though raw SQL is cleaner for `DATE_TRUNC`. Either way, this avoids transferring potentially thousands of rows to perform arithmetic Node.js could avoid.

---

### 18. Widget Dark Mode MediaQueryList Listener Never Removed
**File:** `/Users/abhinav/Development/chatforge/packages/widget/src/widget.ts` lines 244–248

```typescript
mq.addEventListener('change', (e) => {
  this.host.classList.toggle('cf-dark', e.matches);
});
```

When `destroy()` is called (line 141), the MediaQueryList event listener is not removed. The listener holds a reference to `this.host` which prevents the widget DOM subtree from being garbage collected after `destroy()`. This is a memory leak for any application that creates and destroys the widget multiple times (e.g., SPAs with route-based mounting).

**Fix:** Store the handler and the `mq` reference and remove it in `destroy()`:

```typescript
private mqHandler: ((e: MediaQueryListEvent) => void) | null = null;
private mq: MediaQueryList | null = null;

// In destroy():
this.mq?.removeEventListener('change', this.mqHandler!);
```

---

### 19. `knowledgeDocument` `content` Column Not Selected-Out in List Views
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/knowledge/knowledge.service.ts` lines 155–162 and `packages/server/src/modules/admin/admin.service.ts` lines 138–154

`KnowledgeService.listDocuments` fetches all columns including `content` (which can be thousands of characters of product description) even though the list view only needs metadata. `AdminService.getKnowledgeDocuments` correctly uses `select` to exclude `content`, but `KnowledgeService.listDocuments` does not. This wastes bandwidth on the read path.

**Fix:** Add explicit `select` to `listDocuments`:

```typescript
return db.knowledgeDocument.findMany({
  where: { tenantId },
  orderBy: { createdAt: 'desc' },
  select: {
    id: true, type: true, title: true, status: true,
    chunkCount: true, sourceUrl: true, createdAt: true, updatedAt: true,
  },
});
```

---

### 20. Missing Index on `Tenant.apiKeyHash`
**File:** `/Users/abhinav/Development/chatforge/packages/server/prisma/schema.prisma` lines 18–19

`tenant-resolver.ts` falls back to `prisma.tenant.findUnique({ where: { apiKey } })` for legacy keys. The `apiKey` column has a `@unique` constraint which creates an implicit index, so that lookup is O(log n). However, the `apiKeyHash` column on the `Tenant` model (line 19) has no index and is never queried — but the `ApiKey.keyHash` field does have a `@unique` index on the `api_keys` table. This is fine as-is, but the `Tenant.apiKeyHash` field should either have an index added (if it's ever queried directly) or be removed since hash-based lookup now goes through the `api_keys` table.

---

## Low Impact Optimizations

### 21. Widget Bundle Size at 9.52 KB Gzip (Target <50 KB — Currently Compliant)

The build reports `dist/widget.js 35.28 kB | gzip: 9.52 kB`. This is above the CLAUDE.md stated "currently ~8.4KB gzipped" figure, indicating the widget has grown by ~1.1KB since Phase 3. It remains well within the <50KB target. The primary contributors to bundle size are:
- `styles.ts` — the inline CSS string (~7KB uncompressed) is the largest single string in the bundle. No action needed at this scale.
- No external library dependencies (all vanilla DOM) — this is correct and should be maintained.
- `sourcemap: true` in `vite.config.ts` generates a 73KB source map file alongside the bundle. This is development-useful but should not be served from the production CDN path (ensure the `.map` file is not publicly accessible unless intentional).

---

### 22. Dashboard Bundle Is 746 KB (226 KB Gzip) — No Code Splitting
**File:** `/Users/abhinav/Development/chatforge/packages/dashboard/vite.config.ts`

The build warns about a single 745 KB chunk. While the dashboard is an internal tool and not as latency-sensitive as the widget, the lack of code splitting means the entire Recharts charting library, all React Router pages, and all TanStack Query code loads on the login page. Add manual chunks:

```typescript
// vite.config.ts
build: {
  rollupOptions: {
    output: {
      manualChunks: {
        vendor: ['react', 'react-dom'],
        charts: ['recharts'],
        query: ['@tanstack/react-query'],
      },
    },
  },
},
```

---

### 23. BullMQ Workers Have No Graceful Shutdown Handling
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/app.ts` lines 59–74

Workers are started but never shut down gracefully on `SIGTERM`/`SIGINT`. When the Node.js process is killed (e.g., `Ctrl-C` in dev, pod eviction in production), in-flight jobs may be left in the `active` state and will be re-queued after the lock expires. The queue cleanup function `closeAllQueues()` exists in `lib/queue/index.ts` (line 55) but is never called.

**Fix:** Register shutdown handlers:

```typescript
async function shutdown() {
  await closeAllQueues();
  await disconnectDatabase();
  await disconnectRedis();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
```

---

### 24. Prisma Client Has No Connection Pool Configuration
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/config/database.ts`

`new PrismaClient()` uses default connection pool settings. For PostgreSQL, Prisma's default pool size is `num_physical_cpus * 2 + 1` (typically 5 on a 2-core server). Under concurrent load — multiple SSE connections each waiting on LLM responses — the default may be insufficient. Additionally, there is no `connection_timeout` or `pool_timeout` configured, so a pool exhaustion under load will hang indefinitely.

**Fix:** Configure explicitly and add query logging for slow queries in production:

```typescript
prisma = new PrismaClient({
  datasources: {
    db: { url: process.env.DATABASE_URL },
  },
  log: [{ emit: 'event', level: 'query' }],
});
```

Set `DATABASE_URL` to include `?connection_limit=20&pool_timeout=10` for Prisma's connection URL pool parameters.

---

### 25. SSE: No Server-Side Heartbeat, Relying on Client Reconnect Logic
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/chat/chat.controller.ts` lines 62–108

The SSE stream has no heartbeat (comment or `: keep-alive\n\n` ping). Many HTTP proxies, load balancers, and CDNs (Nginx, Cloudflare) have idle connection timeouts of 30–60 seconds and will silently drop an SSE connection that has no data flowing. For a long LLM response that takes 15–20 seconds to start streaming, this can cause the connection to be dropped before the first token.

**Fix:** Send a comment ping every 15 seconds while awaiting the LLM response, or send an initial `data: {"ping":true}\n\n` immediately after `flushHeaders()`. The widget SSE parser already handles and ignores unknown fields gracefully.

---

### 26. `captureLead` in `chat.service.ts` Uses `findFirst` Instead of `findUnique`
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/chat/chat.service.ts` lines 589–591 and `packages/server/src/modules/lead/lead.service.ts` line 23

Both `ChatService.captureLead` and `LeadService.capture` check for existing leads using `db.lead.findFirst({ where: { email, tenantId } })`. There is a composite index on `(email, tenant_id)` in the schema (line 202 of schema.prisma), but `findFirst` does not guarantee it uses the composite index as efficiently as `findUnique` would. Consider adding a `@@unique([email, tenantId])` constraint so `findUnique` can be used, which also prevents duplicate leads at the database level and eliminates the read-before-write race condition under concurrent requests.

---

### 27. `UsageService.trackMessage` Calls `redis.expire` on Every Message
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/usage/usage.service.ts` lines 13–20

Every message tracked calls `redis.hincrby` then `redis.expire`, unconditionally. The `EXPIRE` call is unnecessary on subsequent messages within the same day since the key already has a TTL from the first message. The original `rate-limit.ts` pattern (only set expire when count == 1) is the correct approach here. This adds one redundant Redis command per message:

```typescript
const pipe = redis.pipeline();
pipe.hincrby(key, 'messages', 1);
pipe.hincrby(key, 'tokens', tokenCount);
pipe.expire(key, REDIS_KEY_TTL_SECONDS, 'NX'); // NX = only set if not already set
await pipe.exec();
```

---

## Positive Findings

1. **Singleton Prisma client** — `getDatabase()` correctly memoizes the `PrismaClient` instance, preventing connection pool exhaustion from multiple instantiations.

2. **Redis singleton** — `getRedis()` similarly memoizes the ioredis connection. A single connection is reused across all middleware and services.

3. **BullMQ queue memoization** — `getQueue()` caches Queue instances in a Map, preventing duplicate queue objects for the same queue name.

4. **Product sync uses content hashing** — `SyncService.syncProducts` computes SHA-256 of product content and only re-embeds changed products. This correctly avoids redundant embedding API calls on the 6-hour sync cycle.

5. **Parallel RAG + product search** — `chat.service.ts` correctly runs `buildContext` and `searchProducts` in parallel via `Promise.all` (line 312), avoiding sequential latency when both are needed.

6. **Shadow DOM for widget isolation** — The widget correctly uses Shadow DOM which prevents CSS and JS leakage to/from the host page. No runtime framework dependency.

7. **Fire-and-forget `lastUsedAt` update** — `tenant-resolver.ts` correctly does not await the `lastUsedAt` update (line 30), keeping the hot path latency unaffected.

8. **Rate limiter is per-tenant and per-visitor** — The rate limit key includes both `tenantId` and `visitorId`, preventing cross-tenant exhaustion.

9. **Exponential backoff on WooCommerce API** — The adapter correctly implements retry with exponential backoff and distinguishes 4xx (non-retryable) from 5xx (retryable) errors.

10. **Widget SSE reader releases lock in `finally`** — `sse-parser.ts` line 47 calls `reader.releaseLock()` in a `finally` block, ensuring the ReadableStream lock is always released even on error or abort.

11. **AbortController on widget SSE** — The widget correctly passes an `AbortSignal` to `sendMessage` and checks `signal.aborted` during the read loop (line 40 of `sse-parser.ts`), enabling clean cancellation when the user closes the chat window mid-stream.

12. **pgvector extension is in the same Postgres instance** — Avoiding a separate vector DB (Pinecone, Weaviate) eliminates network hops for similarity search and simplifies the operational footprint. Once the HNSW index is added (issue #3 above), this is the correct architecture for this scale.
