# 🔧 ChatForge — Architecture Review Fix Plan

## How to use this

Open Claude Code in your `chatforge/` directory and paste the **MASTER PROMPT** at the bottom of this file. It will spawn agent teams in waves, fix everything in the right order, and verify each wave before moving to the next.

---

## Why this order matters

The reviews found 115 issues across security, performance, code quality, and documentation. You can't just throw all of them at agents in parallel because:

1. **Some fixes block others.** You can't safely refactor `req.user!` patterns (Quality M1) until auth is actually enforced on every endpoint (Security C-01). You can't add the `requireSecretKey` middleware tests until the middleware exists.
2. **Some fixes touch the same files.** If two agents edit `tenant.controller.ts` at the same time, the second one's changes get clobbered.
3. **Some fixes need the foundation in place first.** The `AppError` class (Quality H1) needs to exist before you can replace 14 ad-hoc error patterns. The `getAuthUser()` helper needs to exist before you can replace `req.user!` everywhere.

So the work happens in **5 sequential waves**, with parallel agents inside each wave working on non-overlapping files.

---

## Wave-by-wave plan

### Wave 1 — P0 Security (sequential, single agent)
**Why sequential:** All P0 security fixes touch core middleware (auth, tenant resolver, rate limit, error handler) and controllers (tenant, integration, analytics, admin, knowledge). High overlap. One agent does this carefully end-to-end.

**Fixes:** Items 1-8 from review-summary.md (all P0)
- Tenant CRUD ownership checks
- Integration sync — ignore body.tenantId, add auth
- Analytics endpoint auth
- SSRF validation (URL allow-list utility)
- Rate limit by IP not visitorId
- `requireSecretKey` middleware
- Widget config Zod validation
- Error handler — generic message + structured logging

### Wave 2 — Foundations (parallel, 2 agents)
**Why parallel:** These two agents touch completely different files. Foundation work that everything else depends on.

**Agent A — Shared utilities**
- Create `AppError` class in `packages/server/src/lib/errors.ts`
- Create `getAuthUser()` helper in `packages/server/src/lib/request-context.ts`
- Create `getTenantId()` helper in same file
- Create `validateOutboundUrl()` SSRF guard in `packages/server/src/lib/url-guard.ts`
- Cache `parseEnv()` in `packages/server/src/config/env.ts`
- Tests for all of the above

**Agent B — Database & migrations**
- Add HNSW index migration on `knowledge_chunks.embedding`
- Add composite indexes: `conversations(tenantId, startedAt)`, `chat_messages(conversationId, role, createdAt)`, `analytics_events(tenantId, createdAt)`
- Add `refreshTokenHash` column to refresh_tokens table
- Migration to backfill (or just expire all existing refresh tokens, since hashes can't be derived)

### Wave 3 — P1 Performance + Security Hardening (parallel, 3 agents)
**Why parallel:** Three agents on three different modules. No file overlap.

**Agent A — Knowledge & RAG performance**
- Batch upsert in `knowledge.service.ts` (replace N+1 with batches of 50-100)
- Wire HNSW index into vector search query
- Cache tenant config in Redis (5-min TTL)
- Parallelize sequential DB calls in `sendMessageStream` (steps 3+4 with step 2)

**Agent B — Integration adapter performance**
- Concurrent fetching with `p-limit(5)` for WooCommerce variations
- Always use Basic auth header (never query params)
- Don't store credentials in BullMQ job data — look up from DB in worker
- Fix analytics worker date bug (compute yesterday inside worker)

**Agent C — Auth & rate limiting hardening**
- Hash refresh tokens with SHA-256 (uses Wave 2 migration)
- JWT access token default → 15 minutes
- Lua script for atomic INCR+EXPIRE rate limiter
- Add `.max(128)` to visitorId schema
- Clamp `days` query param to 1-365
- Add `tenantId` AND clause to `deleteByDocument` SQL
- Escape `"` in markdown href values
- Validate `https?://` before product card URL `.href` assignment
- Migrate or remove legacy `cf_` plaintext key lookup

### Wave 4 — Code Quality Cleanup (parallel, 2 agents)
**Why parallel:** Refactor work that uses the foundations from Wave 2. No file overlap between agents.

**Agent A — Replace patterns with helpers**
- Replace all `(error as Error).statusCode` with `AppError` class
- Replace all `req.user!` with `getAuthUser(req)`
- Replace all `res.locals as string` with `getTenantId(res)`
- Wire all unused Zod schemas into their routers
- Extract widget controller logic into `WidgetService`

**Agent B — Dead code & duplication**
- Delete `packages/server/src/jobs/` directory
- Delete `llm-client.ts` and `embedding-client.ts` shims
- Extract stop-words to shared constant
- Extract keyword extraction to shared utility
- Extract API key resolution to shared helper (used in 3 files)
- Fix widget dark mode listener leak in `destroy()`
- Fix dashboard bundle: add `manualChunks` in Vite config
- Use SQL aggregation instead of loading all rows for analytics
- Read `getPopularQuestions` from pre-aggregated `analytics_daily`
- Pipeline Redis + parallelize DB in usage flush

### Wave 5 — Tests, Docs, Ops (parallel, 3 agents)
**Why parallel:** Three completely separate concerns.

**Agent A — Missing tests**
- Controller tests for all 10 controllers (focus: auth flow, tenant CRUD, chat SSE streaming)
- Middleware tests (auth, tenant-resolver, rate-limit, error-handler, requireSecretKey)
- TenantService tests (CRUD + API key generation)
- Target: 80%+ coverage on controllers and middleware

**Agent B — Documentation**
- Create root `README.md` (project overview, quick start, architecture diagram)
- Create per-package `README.md` for core, server, widget, dashboard
- Create `.env.example` from `EnvSchema` (all 18 vars documented)
- Generate OpenAPI 3.0 spec for all 35+ endpoints (use the api-docs agent)
- Update `CLAUDE.md`: fix env vars list (remove ENCRYPTION_KEY, add the 13 missing), fix commands list (remove the 7 that don't exist), update React 18 → React 19
- Add JSDoc to all public services, controllers, and core types

**Agent C — Operations & resilience**
- Wire `closeAllQueues()` into SIGTERM handler in `app.ts`
- Add SSE heartbeat (30s ping) in chat streaming
- Configure Prisma connection pool (`?connection_limit=20&pool_timeout=20`)
- Add health check endpoint `/healthz` that pings DB + Redis

---

## Verification gates between waves

After each wave completes, the lead must run:
```bash
pnpm install
pnpm db:migrate
pnpm tsc --noEmit
pnpm lint
pnpm test
```

If any of these fail, fix before starting the next wave. The agents in the next wave assume the previous wave is green.

---

# 🚀 MASTER PROMPT — Paste this into Claude Code

```
We just completed an architecture review and have 4 detailed reports in docs/:
- docs/review-summary.md
- docs/review-security.md
- docs/review-performance.md
- docs/review-code-quality.md
- docs/review-documentation.md

Read all 5 files first to understand the full scope.

We need to fix EVERY issue across critical, high, medium, and low severity. The fix plan is in docs/review-fix-plan.md — read that too.

Execute the 5 waves in order:

## Wave 1 — P0 Security (single agent, you handle this directly, no team)

You personally fix all 8 P0 security issues from review-summary.md sections 1-8. These touch overlapping middleware and controller files, so do them sequentially yourself. After each fix, run the tests for that module. After all 8 are done, run the full verification:
- pnpm tsc --noEmit
- pnpm lint  
- pnpm test

Commit with message: "fix(security): address all P0 critical security issues from architecture review"

## Wave 2 — Foundations (spawn 2 teammates)

Now create an agent team with 2 teammates working in parallel. They MUST NOT touch the same files.

Teammate "foundations-utils":
Create the shared utilities that everything else depends on:
1. packages/server/src/lib/errors.ts — AppError class with statusCode, code, isOperational properties
2. packages/server/src/lib/request-context.ts — getAuthUser(req) and getTenantId(res) typed helpers
3. packages/server/src/lib/url-guard.ts — validateOutboundUrl() that blocks RFC-1918, loopback, link-local, and non-HTTPS schemes
4. Cache the result of parseEnv() in packages/server/src/config/env.ts (one-time evaluation)
5. Write Vitest unit tests for all of the above
6. Run pnpm test:server when done

Teammate "foundations-db":
Database migrations and schema changes:
1. Add HNSW index on knowledge_chunks.embedding using vector_cosine_ops (m=16, ef_construction=64)
2. Add composite indexes to prisma/schema.prisma:
   - @@index([tenantId, startedAt]) on Conversation
   - @@index([conversationId, role, createdAt]) on ChatMessage
   - @@index([tenantId, createdAt]) on AnalyticsEvent
3. Add refreshTokenHash column to RefreshToken model (String, indexed)
4. Add migration that expires all existing refresh tokens (since plaintext can't be hashed retroactively)
5. Run pnpm db:migrate to create the migration
6. Verify with pnpm prisma validate

Wait for BOTH teammates to finish. Then YOU run:
- pnpm install
- pnpm db:migrate
- pnpm tsc --noEmit
- pnpm test

If green, commit: "refactor(foundation): add shared utilities, indexes, and security migrations"

## Wave 3 — P1 Performance + Security Hardening (spawn 3 teammates)

Create a new agent team with 3 teammates. They work on completely different modules — verify no file overlap before spawning.

Teammate "perf-knowledge-rag":
Module: packages/server/src/modules/knowledge/ and chat/
1. Replace N+1 INSERT in knowledge.service.ts with batch upsert (50-100 rows per query)
2. Wire the HNSW index into the vector similarity search
3. Cache tenant config in Redis with 5-min TTL (use the existing Redis client)
4. Parallelize sendMessageStream steps 3+4 with step 2 using Promise.all
5. Add tests that verify the new batch insert behaves correctly

Teammate "perf-integration":
Module: packages/server/src/modules/integration/ and analytics/
1. Concurrent variation fetching in woocommerce.adapter.ts using p-limit(5) — install if not present
2. Force Basic auth header in WooCommerce calls; remove query-param auth path
3. Remove credentials from BullMQ job data; worker should look up tenant from DB
4. Fix analytics-worker.ts date bug — compute yesterday inside the worker, not in scheduler
5. Add tests for the date computation and the credential lookup pattern

Teammate "sec-hardening":
Module: packages/server/src/modules/auth/, middleware/, and shared validation
1. Hash refresh tokens with SHA-256 in auth.service.ts (uses Wave 2 column)
2. Change JWT access token default from 7 days to 15 minutes in env.ts
3. Replace rate-limit.ts INCR+EXPIRE with atomic Lua script
4. Add .max(128) to visitorId Zod schema
5. Clamp days query param to 1-365 in analytics schema
6. Add AND tenant_id clause to deleteByDocument raw SQL
7. Escape " in markdown href rendering
8. Validate https?:// before product card URL assignment in widget
9. Remove or hash-migrate legacy cf_ plaintext key lookup
10. Add tests for each fix

Wait for all 3 teammates. Then YOU run full verification. Commit: "perf: optimize hot paths and harden security per architecture review"

## Wave 4 — Code Quality Cleanup (spawn 2 teammates)

Create an agent team with 2 teammates. They share zero files.

Teammate "quality-helpers":
Use the foundation utilities from Wave 2 to clean up patterns codebase-wide:
1. Find all occurrences of (error as Error).statusCode and replace with AppError throws
2. Find all req.user! and replace with getAuthUser(req)
3. Find all res.locals as string and replace with getTenantId(res)
4. Wire all unused Zod schemas into their routers (TriggerSyncSchema, RevokeApiKeySchema, etc — see Quality H4, C5, C6)
5. Extract widget controller logic into a new packages/server/src/modules/widget/widget.service.ts
6. Run tests after each batch of changes

Teammate "quality-deadcode":
Module: cleanup work, no overlap with helpers agent
1. Delete packages/server/src/jobs/ directory entirely
2. Delete packages/server/src/lib/llm-client.ts and embedding-client.ts shims
3. Extract stop-words to packages/core/src/constants/stop-words.ts
4. Extract keyword extraction to packages/core/src/utils/keywords.ts
5. Extract API key resolution to packages/server/src/lib/api-key.ts
6. Fix widget dark mode listener leak — store reference, remove in destroy()
7. Update packages/dashboard/vite.config.ts with manualChunks for code splitting
8. Replace in-memory analytics aggregation with SQL aggregation queries
9. Read getPopularQuestions from analytics_daily table instead of raw messages
10. Pipeline Redis ops in usage flush; parallelize DB writes

Wait for both. Run full verification. Commit: "refactor(quality): replace ad-hoc patterns with shared helpers, remove dead code"

## Wave 5 — Tests, Docs, Ops (spawn 3 teammates)

Final wave. 3 teammates, 3 separate concerns.

Teammate "tests":
Add the missing test coverage:
1. Controller tests for all 10 controllers (auth, tenant, chat, integration, analytics, admin, widget, knowledge, conversation, lead) — happy path + error cases + auth checks
2. Middleware tests for auth, tenant-resolver, rate-limit, error-handler, requireSecretKey
3. TenantService tests for CRUD operations and API key generation/rotation
4. Special focus: chat SSE streaming path needs integration test with mock LLM
5. Target: 80%+ coverage on controllers and middleware. Run pnpm test:coverage to verify

Teammate "docs":
1. Create root README.md with: project description, architecture diagram (text-based), quick start (clone → install → migrate → seed → dev), tech stack table, links to package READMEs
2. Create README.md in each package: core, server, widget, dashboard
3. Create .env.example by reading EnvSchema from config/env.ts — every var with a comment explaining what it does and example values
4. Generate openapi.yaml using the api-docs agent (claude-haiku model) — scan all routers in modules/, extract Zod schemas, output to packages/server/docs/openapi.yaml
5. Update CLAUDE.md: 
   - Fix env vars section (remove ENCRYPTION_KEY which doesn't exist, add the 13 missing ones from EnvSchema)
   - Fix commands section (remove the 7 commands that don't exist in package.json)
   - Update "React 18" to "React 19" in dashboard description
6. Add JSDoc comments to all public exports in services, controllers, and core types

Teammate "ops":
1. Add SIGTERM handler in app.ts that calls closeAllQueues() and closes Prisma + Redis connections gracefully (10s timeout)
2. Add SSE heartbeat in chat streaming — send ":\n\n" every 30 seconds to keep connection alive through proxies
3. Configure Prisma connection pool: append ?connection_limit=20&pool_timeout=20 to DATABASE_URL or set in datasource block
4. Create GET /healthz endpoint that returns 200 if DB and Redis are reachable, 503 otherwise. No auth.
5. Test the graceful shutdown by sending SIGTERM and verifying clean exit

Wait for all 3. Final verification. Commit: "chore: add tests, docs, and operational hardening"

## After all waves

Run one final full verification:
- pnpm install
- pnpm db:migrate  
- pnpm tsc --noEmit
- pnpm lint
- pnpm test
- pnpm build

Then read docs/review-summary.md one more time and create docs/review-completion-report.md that maps every issue (Critical, High, Medium, Low across all 4 reports) to the commit that fixed it. Mark anything intentionally skipped with a justification.

Push to main when complete.
```

---

## Notes for you (Abhinav)

- **Wave 1 is sequential because security fixes are surgical.** Don't let agents touch this in parallel — too easy to miss an `AND tenantId = ?` clause when 3 agents are racing through controllers.
- **Each wave commits separately.** This gives you clean rollback points if a wave introduces a regression.
- **If any agent gets stuck, you can intervene via tmux** — install tmux first if you haven't (`brew install tmux`). Then each teammate gets its own pane and you can watch them all work.
- **Total estimated time:** 8-12 hours of agent work depending on how much your tests catch on the first pass. On Max 20x plan this is well within your token budget.
- **Stop after Wave 1 and inspect** before letting Waves 2-5 run. Wave 1 is the most critical — if those fixes look good, the rest is mostly mechanical work that agents handle well.
