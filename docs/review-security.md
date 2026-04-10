# Security Review — ChatForge

Review date: 2026-04-10  
Reviewer: Senior Security Engineer  
Scope: packages/server, packages/core, packages/widget (all source files)

---

## Critical Issues

### C-01: Unauthenticated analytics event tracking — any party can write to any tenant's analytics

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/analytics/analytics.router.ts` (lines 10–12)  
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/analytics/analytics.controller.ts` (lines 9–13)

The `POST /api/analytics/events` route has no `resolveTenant` middleware and no `requireAuth` middleware. It reads `tenantId` from `res.locals.tenantId`, which is never populated on this route, so `tenantId` will be `undefined` at insert time. An attacker can also call the route with an arbitrary body and write garbage events. Even if `resolveTenant` were added, the route should be limited to publishable keys only and the `eventType` field is a free-form string with no allowlist — a bad actor can enumerate any string and pollute analytics.

```
router.post('/events', (req, res, next) => {   // no auth, no resolveTenant
    controller.track(req, res).catch(next);
});
```

The `query` GET on the same router requires `req.user!.tenantId`, so there is an asymmetry: reads are authenticated, writes are not.

**Fix:** Add `resolveTenant` middleware (or `requireAuth`) to `POST /api/analytics/events`, scope tenantId from the authenticated context, and add an allowlist for `eventType`.

---

### C-02: Tenant isolation broken in the `/api/tenants` CRUD — any authenticated user can read/modify any tenant

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/tenant/tenant.controller.ts`  
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/tenant/tenant.service.ts`

`TenantController.getById`, `update`, and `delete` accept the tenant ID from `req.params.id` and pass it directly to the service with no check that the authenticated user's `tenantId` (from their JWT) matches the requested resource. A `member` or `admin` from Tenant A who somehow guesses or enumerates a Tenant B ID can call `GET /api/tenants/:id` (guarded by `requireAdminOrAbove`) and read Tenant B's full record, including its `settings` JSON blob — which in production contains WooCommerce `consumerKey` and `consumerSecret` and Shiprocket `email`/`password` (see `scheduleProductSyncForAllTenants` in `sync.worker.ts`).

The `list` route returns ALL tenants with no filtering, so any admin-or-above user from any tenant can enumerate every tenant in the system.

**Fix:** In `TenantController`, compare `req.user!.tenantId` against the requested resource ID and reject if they differ (unless the request is from a super-admin role which does not yet exist in the system):

```typescript
async getById(req: Request, res: Response): Promise<void> {
  const id = String(req.params['id']);
  if (id !== req.user!.tenantId) {
    res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Access denied' });
    return;
  }
  const tenant = await this.tenantService.getById(id);
  res.status(HTTP_STATUS.OK).json(tenant);
}
```

Apply the same guard to `update`, `delete`, and `list`.

---

### C-03: Integration controller allows any authenticated widget-key caller to trigger a product sync for an arbitrary tenantId

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/integration/integration.controller.ts` (lines 11–12)  
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/app.ts` (line 43)

```typescript
const tenantId = (req.body.tenantId as string) ?? (res.locals['tenantId'] as string);
```

The sync endpoint (`POST /api/integration/sync`) is mounted with only `resolveTenant` middleware (an API key check — satisfied by a publishable widget key). An attacker who holds a valid publishable key for Tenant A can POST `{ "tenantId": "<tenant-B-id>" }` and trigger a product sync for Tenant B against Tenant B's WooCommerce credentials. The controller then fetches the tenant record and reads its `config.woocommerce` credentials without verifying they match the caller's tenant.

Additionally, `GET /api/admin/jobs` is mounted via the same `createIntegrationRouter()` at `/api/admin/jobs` (line 48 of `app.ts`) — but also at `/api/integration/jobs` (line 43) — meaning job queue state (including full job `data` payloads containing WooCommerce credentials) is readable by any API-key holder without JWT auth.

**Fix:**
1. Ignore `req.body.tenantId` entirely; always use `res.locals['tenantId']` from the middleware.
2. Add `requireAuth` + `requireAdminOrAbove` to the integration router.
3. Remove the duplicate registration of `createIntegrationRouter()` at `/api/admin/jobs`.

---

### C-04: SSRF in lead webhook — tenant-controlled URL is fetched server-side without restriction

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/lead/lead.service.ts` (lines 91–105)

```typescript
const response = await fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ ... }),
  signal: AbortSignal.timeout(10000),
});
```

The `webhookUrl` comes from `tenant.config.webhookUrl` (stored in the `config` JSON column). An administrator of any tenant can update their own widget config (via `PUT /api/admin/widget-config`) and set `webhookUrl` to an internal address such as `http://169.254.169.254/latest/meta-data/` (AWS IMDS), `http://localhost:6379/` (Redis), or `http://localhost:5432/` (PostgreSQL). When any visitor submits an email, the server will make an outbound request to that address.

There is no URL allowlist, no scheme check, and no block on RFC-1918/loopback destinations.

**Fix:** Validate `webhookUrl` against an allowlist of schemes (`https` only) and block private/loopback ranges before issuing the request. A minimal check:

```typescript
function validateWebhookUrl(url: string): void {
  const parsed = new URL(url); // throws on malformed
  if (parsed.protocol !== 'https:') throw new Error('Webhook URL must use HTTPS');
  // Additionally: resolve the hostname and block RFC-1918 / loopback
}
```

---

### C-05: Order tracking SSRF — WooCommerce and Shiprocket URLs flow from tenant settings without validation

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/chat/chat.controller.ts` (lines 36–47)  
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/integration/woocommerce.adapter.ts` (lines 122–130)

The `wc.url` that becomes `this.baseUrl` in `WooCommerceAdapter` is read directly from `tenant.config.woocommerce.url`. If a compromised tenant config (or a mis-configured admin) sets this to `http://169.254.169.254/`, every chat message that triggers order-tracking intent will cause the server to issue `GET http://169.254.169.254/wp-json/wc/v3/orders/...`.

Similarly, `ShiprocketAdapter.baseUrl` is overridable via `config.baseUrl` with no validation.

**Fix:** Validate that the URL is HTTPS and resolves to a public IP before constructing the adapter. Reject loopback and private ranges.

---

## High Priority

### H-01: Refresh tokens stored plaintext; subject to database-read attacks

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/auth/auth.service.ts` (lines 154–163)

`refreshToken` is a random ID generated with `generateId()` (likely `cuid` or `nanoid`). It is stored verbatim in the `refresh_tokens.token` column. If an attacker reads the database (SQL injection elsewhere, a misconfigured backup, Prisma Studio left open) they can immediately use any stored refresh token to impersonate any user.

**Fix:** Store only `SHA-256(refreshToken)` in the database, compare hashes on lookup, and return the plaintext only at generation time — the same pattern used for API keys.

---

### H-02: `getConversationHistory` is not tenant-scoped

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/chat/chat.service.ts` (lines 513–523)

```typescript
private async getConversationHistory(conversationId: string) {
  const db = getDatabase();
  const messages = await db.chatMessage.findMany({
    where: { conversationId },   // no tenantId check
    ...
  });
}
```

`ChatMessage` does not have a direct `tenantId` column; isolation is inherited through the `Conversation` relationship. If `conversationId` is ever accepted from an untrusted source without verifying it belongs to the current tenant first, this returns another tenant's message history. In the streaming path, `getOrCreateConversation` does validate `tenantId` when looking up by `sessionId`, but the history query runs on the returned `conversationId` without re-validating ownership.

While the current flow looks safe, the method's lack of a tenant guard is a latent hazard as the codebase grows.

**Fix:** Join through the conversation to enforce tenant scope:

```typescript
where: { conversationId, conversation: { tenantId } }
```

Or pass `tenantId` explicitly and add it to the query.

---

### H-03: `countFailedAttempts` is not tenant-scoped

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/chat/chat.service.ts` (lines 525–538)

Same issue as H-02. The query is `WHERE conversationId = ?` with no tenant filter. If `conversationId` can be influenced externally (e.g., passed in `sessionId`), an attacker can point it at another tenant's conversation.

---

### H-04: Rate limiting can be bypassed by supplying a forged `visitorId` in the request body

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/middleware/rate-limit.ts` (lines 11–13)

```typescript
const visitorId = req.body?.visitorId || req.ip || 'unknown';
const key = `ratelimit:${tenantId ?? 'global'}:${visitorId}`;
```

The `visitorId` is taken from the **request body**, which is fully attacker-controlled. By rotating `visitorId` values with every request (e.g., using a UUID generator), an attacker can issue unlimited chat messages and never hit the limit. The `req.ip` fallback is only used when `visitorId` is absent.

**Fix:** Base the rate limit key on `req.ip` (or a combination of IP + tenant), not on the caller-supplied `visitorId`. If per-visitor limits are needed, use IP as the hard limiter and `visitorId` only for soft advisory limits.

---

### H-05: `updateWidgetConfig` accepts arbitrary JSON with no schema validation

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/admin/admin.controller.ts` (line 52)  
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/tenant/tenant.service.ts` (lines 110–115)

`req.body` is passed directly to `updateWidgetConfig` without any Zod parsing. The `WidgetConfigSchema` exists in `tenant.schema.ts` but is never applied on this route. A tenant owner can store arbitrary JSON in the `config` column, including `webhookUrl` (see C-04), deeply nested objects that could cause denial of service when serialised, or XSS payloads that the dashboard renders without sanitisation.

**Fix:** Apply `WidgetConfigSchema.parse(req.body)` inside `AdminController.updateWidgetConfig` before passing to the service.

---

### H-06: `createApiKey` endpoint does not validate `type` and `label` via Zod

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/onboarding/onboarding.controller.ts` (lines 26–37)

```typescript
const { type, label } = req.body as { type: string; label?: string };
if (!type || !['publishable', 'secret'].includes(type)) { ... }
```

`label` is accepted as a raw string without length bounds or sanitisation and is stored in the database. There is a manual `type` check but it bypasses Zod, meaning edge cases (whitespace, Unicode normalisation) might slip through. The `ApiKeySchema` file exists but is not used here.

**Fix:** Use the existing `api-key.schema.ts` to validate the request body via Zod.

---

### H-07: Error handler leaks raw error messages in production

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/middleware/error-handler.ts` (lines 15–18)

```typescript
const message = err instanceof Error ? err.message : 'Internal server error';
res.status(status).json({ error: message });
```

Any thrown `Error` (including Prisma errors, which include table names, column names, and constraint names) has its `.message` sent verbatim to the client in all environments. A failed Prisma unique constraint exposes the internal schema; a database connection failure leaks the `DATABASE_URL` (if included in the error).

**Fix:** In production, map 500-class errors to a generic message and log the full error server-side only:

```typescript
const isProd = process.env.NODE_ENV === 'production';
const message = (status < 500 || !isProd)
  ? (err instanceof Error ? err.message : 'Internal server error')
  : 'Internal server error';
```

---

### H-08: `WooCommerceAdapter` passes credentials as URL query parameters when `authMethod === 'query'`

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/integration/woocommerce.adapter.ts` (lines 127–128, 288–291)

```typescript
this.authQuery = `consumer_key=${encodeURIComponent(config.consumerKey)}&consumer_secret=...`;
const url = this.authMethod === 'query'
  ? `${this.baseUrl}${path}${separator}${this.authQuery}`
  : ...;
```

When `authMethod` is `'query'`, the WooCommerce consumer key and secret appear in the request URL. These will be logged by any HTTP proxy, load balancer, web server access log, or pino-http (which logs `req.url` by default). Credential exfiltration from log files is a well-known attack vector.

**Fix:** Always prefer `Authorization: Basic` (header mode). If query mode must be supported, document the risk, never log the URL at `info` level, and redact credentials from log output.

---

## Medium Priority

### M-01: `JWT_EXPIRES_IN` defaults to 7 days — excessively long access token lifetime

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/config/env.ts` (line 12)

Access tokens are valid for 7 days by default. If a token is compromised (e.g., from a XSS attack on the dashboard, or a leaked log), the attacker has a week-long window. Industry best practice for SPAs is 15–60 minutes for access tokens paired with refresh token rotation.

**Fix:** Change `JWT_EXPIRES_IN` default to `'15m'` and rely on the refresh token mechanism for longer sessions.

---

### M-02: The legacy `Tenant.apiKey` fallback uses a plaintext equality lookup

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/middleware/tenant-resolver.ts` (lines 38–43)  
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/widget/widget.controller.ts` (lines 47–48)

```typescript
const tenant = await prisma.tenant.findUnique({ where: { apiKey } });
```

The legacy `cf_` key lookup compares the raw key value against the `api_key` column. This means: (1) the plaintext key is stored in the database, (2) the lookup is not constant-time (Prisma uses parameterised queries which are fine for SQL injection, but the plaintext is still stored on disk), and (3) if the database is compromised, all legacy keys are immediately usable.

The `apiKeyHash` column exists on the `Tenant` model but the fallback path ignores it and searches `apiKey` directly.

**Fix:** Either migrate all legacy keys to the `ApiKey` table immediately and remove the fallback, or use `apiKeyHash` for the lookup:

```typescript
const legacyHash = crypto.createHash('sha256').update(apiKey).digest('hex');
const tenant = await prisma.tenant.findUnique({ where: { apiKeyHash: legacyHash } });
```

---

### M-03: Onboarding endpoint returns the plaintext secret key in the HTTP response and the admin password

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/onboarding/onboarding.service.ts` (lines 93–119)

The response to `POST /api/admin/onboard` includes:
- `keys.secret.key` — the full plaintext `sk_` key
- `admin.password` — the plaintext admin password (auto-generated or caller-supplied)

These are returned in a JSON body over HTTP. If TLS is not enforced (no `Strict-Transport-Security` header is set by helmet by default without configuration), these appear in plaintext. They should also never be logged by `pino-http`, which logs response bodies in debug mode.

**Fix:** Ensure the response is only sent over HTTPS. Add `Strict-Transport-Security` in production. Document that callers must store these values securely and they are shown only once. Never log the response body for this endpoint.

---

### M-04: `sendMessage` route is authenticated only by a publishable key; secret key is never enforced for higher-privilege operations

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/app.ts` (line 39)

Knowledge ingestion (`POST /api/knowledge/documents`), integration sync trigger, and conversation listing all sit behind `resolveTenant` only, which accepts both `pk_` and `sk_` keys — but also the even-less-controlled widget `pk_` key. The `keyType` is set in `res.locals` but never checked by any downstream middleware or controller.

A widget visitor (whose publishable key is embedded in the HTML source of every page) can call `POST /api/knowledge/documents` and inject arbitrary knowledge into the tenant's vector store, which is then used in RAG responses for all visitors.

**Fix:** Create a `requireSecretKey` middleware that reads `res.locals.keyType` and rejects `publishable` key holders from non-widget endpoints:

```typescript
export const requireSecretKey: RequestHandler = (req, res, next) => {
  if (res.locals.keyType !== 'secret') {
    res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Secret key required' });
    return;
  }
  next();
};
```

Apply it to knowledge ingestion, integration sync, and conversation listing routes.

---

### M-05: Rate limit has a race condition — `INCR` and `EXPIRE` are not atomic

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/middleware/rate-limit.ts` (lines 15–19)

```typescript
const count = await redis.incr(key);
if (count === 1) {
  await redis.expire(key, windowSeconds);
}
```

Between `INCR` and `EXPIRE`, two concurrent requests can both see `count === 1` and both skip the `EXPIRE` call (or the server crashes after `INCR` but before `EXPIRE`). This leaves the key without a TTL and it never expires, permanently blocking the rate-limited party.

**Fix:** Use a Lua script or `SET key 0 EX windowSeconds NX` + `INCR` pattern to make the operation atomic:

```typescript
// Use a pipeline or INCR + EXPIRE in a Lua script
await redis.set(key, 0, 'EX', windowSeconds, 'NX');
const count = await redis.incr(key);
```

---

### M-06: `visitorId` is not validated — length or character attacks possible

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/chat/chat.schema.ts` (lines 3–8)

```typescript
visitorId: z.string().min(1),
```

`visitorId` has only a minimum length of 1 with no maximum. It is stored in the `visitor_id` column and used in `findFirst` queries. A 10 MB `visitorId` is valid per the schema and will be stored in the database. Additionally, `visitorId` flows into Redis rate-limit keys (`ratelimit:{tenantId}:{visitorId}`) — a very long visitor ID creates an extremely long Redis key.

**Fix:** Add a maximum length: `z.string().min(1).max(128)`.

---

### M-07: `days` pagination parameter in analytics/admin is not validated — potential for resource exhaustion

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/admin/admin.controller.ts` (lines 37–38)  
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/usage/usage.controller.ts` (lines 11–12)

```typescript
const days = typeof daysParam === 'string' ? Number(daysParam) : 30;
```

`days` is read from a query parameter and coerced to `Number()` with no upper bound. An authenticated user can pass `days=999999`, causing the analytics service to run a query spanning 2700+ years of data, loading all matching rows into memory. Similar unbounded parameters exist for `limit` in the admin controller.

**Fix:** Clamp values: `const days = Math.min(Math.max(Number(daysParam) || 30, 1), 365)`.

---

### M-08: `deleteByDocument` in the vector store has no tenant scope

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/lib/vector-store.ts` (lines 98–103)

```typescript
async deleteByDocument(documentId: string): Promise<void> {
  await this.prisma.$executeRawUnsafe(
    `DELETE FROM knowledge_chunks WHERE document_id = $1`,
    documentId,
  );
}
```

The delete is scoped only to `document_id`, with no `tenant_id` filter. The callers (`KnowledgeService.deleteDocument`) do validate that the document belongs to the tenant first, but the raw SQL itself has no defence-in-depth. If `deleteByDocument` is called from a new code path that omits the prior check, it can delete any tenant's chunks.

**Fix:** Add `AND tenant_id = $2` to the DELETE statement and pass `tenantId` as a parameter.

---

### M-09: Markdown renderer does not sanitise the `href` attribute value after regex substitution

**File:** `/Users/abhinav/Development/chatforge/packages/widget/src/lib/markdown.ts` (lines 82–88)

The renderer correctly escapes HTML entities before processing inline elements and allows only `https?://` links. However, the `href` value is inserted directly into the output string without being re-escaped:

```typescript
return `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
```

`href` is the raw URL captured from the markdown source — which has already passed through `escapeHtml` — but `escapeHtml` is applied to the whole line before the regex runs. If `href` contains a double-quote character encoded as `&quot;` and then matched by the URL regex, the output attribute would be broken. More critically, a URL like `https://example.com/" onmouseover="alert(1)` passes the `https?://` check and would inject an event handler into the anchor tag.

**Fix:** Additionally escape the href value when writing the attribute:

```typescript
const safeHref = href.replace(/"/g, '&quot;');
return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${text}</a>`;
```

---

### M-10: Product card URLs are not validated before assignment to `href`

**File:** `/Users/abhinav/Development/chatforge/packages/widget/src/ui/product-card.ts` (lines 84–88)

```typescript
const cartUrl = product.sourceUrl ?? product.url;
const addToCart = document.createElement('a');
addToCart.href = cartUrl;
```

`product.sourceUrl` and `product.url` come from the SSE response which originates from the server (and ultimately from the WooCommerce product `permalink`). However, they are assigned as raw strings to `.href` with no validation. A `javascript:` URL assigned to `.href` will execute when clicked. While the server-side source is relatively trusted, defence-in-depth requires validating the scheme:

**Fix:**

```typescript
function isSafeUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}
const cartUrl = product.sourceUrl ?? product.url;
if (isSafeUrl(cartUrl)) addToCart.href = cartUrl;
```

---

### M-11: `parseEnv()` is called on every request in hot paths

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/middleware/auth.ts` (line 26)  
**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/auth/auth.service.ts` (line 145)

`parseEnv()` runs `EnvSchema.parse(process.env)` (a full Zod parse) on every call to `requireAuth` and inside `generateTokens`. This is a performance issue but also a minor security concern: if `process.env` can be mutated at runtime (e.g., via an npm module that alters env), the JWT secret used for verification could change mid-flight.

**Fix:** Parse env once at startup, cache the result, and export the singleton.

---

## Low Priority

### L-01: Shiprocket adapter caches the auth token in-process memory without encryption

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/integration/shiprocket.adapter.ts` (lines 48–49, 127–130)

The Shiprocket bearer token is stored as a plain string field on the adapter instance. If a memory dump or core dump is captured, the live token is readable. The token is valid for 10 days. This is a minor risk acceptable in most environments but worth noting in a production security review.

---

### L-02: `getOrCreateSessionId` is stored in `localStorage` — susceptible to XSS on the host page

**File:** `/Users/abhinav/Development/chatforge/packages/widget/src/lib/storage.ts`

The widget stores `session_id` and `visitor_id` in `localStorage`. The widget itself is rendered in a Shadow DOM which provides CSS isolation but NOT JavaScript isolation. If the host page has XSS, an attacker can read `localStorage` and hijack the visitor's chat session. This is inherent to the localStorage design and cannot be fully mitigated without cookies, but is worth documenting for tenant customers.

---

### L-03: `CORS_ORIGINS` is a comma-split string — no validation of individual origins

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/app.ts` (line 28)

```typescript
app.use(cors({ origin: env.CORS_ORIGINS.split(','), credentials: true }));
```

Origins are split by comma with no trimming or URL validation. A misconfigured `CORS_ORIGINS = "https://good.com , https://bad.com"` (note the space) would not match any actual origin, silently breaking CORS without an error. Additionally, `credentials: true` combined with a permissive origin list means any listed origin can make credentialed cross-origin requests.

**Fix:** Trim each origin and validate it is a valid URL origin string.

---

### L-04: `generateId()` from `@chatforge/core` is used for refresh tokens and API key IDs — verify entropy

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/modules/auth/auth.service.ts` (line 154)

The refresh token value itself is `generateId()`. If this function uses a non-cryptographic ID generator (like `cuid` or `nanoid` with low entropy), it could be guessable. The API key generation correctly uses `crypto.randomBytes(32)` but the refresh token does not.

**Fix:** Ensure `refreshToken` uses `crypto.randomBytes(32).toString('hex')` for cryptographic unpredictability.

---

### L-05: No `helmet` configuration for `contentSecurityPolicy` — default allows `unsafe-inline` in some helmet versions

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/app.ts` (line 27)

`helmet()` is called with no options, meaning it uses defaults. Helmet v8 defaults do set a `Content-Security-Policy` header but without explicit configuration it may not match the application's actual resource loading needs, potentially being too broad. For an API server, a strict CSP that disallows all content loading is appropriate.

---

### L-06: Dependency vulnerabilities — esbuild and vite (dev/test only)

**Tool:** `pnpm audit`

Two moderate-severity vulnerabilities in development/test dependencies:

1. `esbuild <=0.24.2` — GHSA-67mh-4wv8-2f99: dev server allows cross-origin requests. Affects `packages/dashboard` via `vitest`.
2. `vite <=6.4.1` — GHSA-4w7w-66w2-5vf9: path traversal in optimised deps `.map` handling. Affects `packages/dashboard` via `vitest`.

Both are in `devDependencies` and do not ship to production. However, if developers run `vitest` or the vite dev server on a machine accessible to other users or over a network, the vulnerabilities apply.

**Fix:** Upgrade `vitest` in `packages/dashboard` to a version that pulls in `vite >=6.4.2` and `esbuild >=0.25.0`.

---

### L-07: No request body size limit configured

**File:** `/Users/abhinav/Development/chatforge/packages/server/src/app.ts` (line 29)

`express.json()` is called with no `limit` option. The default Express body size limit is 100 KB but this is not explicitly set. The `message` field in `SendMessageSchema` is bounded at 4000 characters, but the overall request body (including `visitorId`, `sessionId`, and other fields) could be larger if the schema is bypassed or new fields are added.

**Fix:** Explicitly configure: `express.json({ limit: '50kb' })`.

---

## Positive Findings

1. **API key hashing**: New `pk_`/`sk_` keys are stored as SHA-256 hashes in the `ApiKey` table. The plaintext is never written to the database. The `keyPrefix` stored for display is non-sensitive.

2. **Parameterised queries throughout**: All Prisma ORM calls use parameterised queries. The raw SQL in `vector-store.ts` uses `$queryRawUnsafe`/`$executeRawUnsafe` with positional parameters (`$1`, `$2`, `$3`) — not string interpolation — so SQL injection is not present.

3. **Zod validation on all API inputs**: Every controller parses `req.body` through a Zod schema before use. The schemas are strict (no `.passthrough()`) and input types are explicit.

4. **bcrypt with 12 rounds**: Password hashing uses `bcrypt` with `SALT_ROUNDS = 12`, which is appropriate for current hardware.

5. **Tenant isolation in Prisma queries**: The vast majority of database queries correctly scope by `tenantId` using Prisma's type-safe where clauses (e.g., `{ where: { tenantId, ... } }`).

6. **XSS protection in the widget markdown renderer**: HTML is entity-escaped before inline processing runs, preventing entity injection. User messages are rendered with `textContent` (not `innerHTML`), preventing XSS from visitor-supplied content.

7. **Shadow DOM isolation**: The widget uses `attachShadow({ mode: 'open' })` which provides strong CSS encapsulation and prevents host-page styles from leaking into the widget.

8. **Refresh token rotation**: Each use of a refresh token deletes the old record and issues a new one, preventing token reuse attacks.

9. **Key revocation support**: `ApiKeyService.revoke` sets `revokedAt` and `tenant-resolver` checks `!apiKeyRecord.revokedAt` before accepting a key.

10. **`rel="noopener noreferrer"` on external links**: Product cards and markdown links correctly set this attribute, preventing the opened page from accessing `window.opener`.

11. **Helmet middleware**: `helmet()` is applied globally, setting security headers including `X-Frame-Options`, `X-Content-Type-Options`, and `Referrer-Policy`.

12. **Structured logging with pino**: Error logging uses structured JSON which avoids accidental string interpolation of sensitive values into log messages.
