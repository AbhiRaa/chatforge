# Lead Generation v3 — Completion Report

Ships the full rewrite outlined in `ancient-orbiting-phoenix.md`. 6 commits, 5 phases, 680 server tests + 50 golden-set fixtures.

## Trigger incident

Real conversation, visitor `aacbf2cf…`, asking about stethoscope SKU 5870. Assistant correctly flagged the product out-of-stock. Visitor shared a phone for restock notification. The resulting lead was saved as `contact / normal / webhookPushed=false` with **no `out_of_stock` tag** — so it never routed to the "hot OOS" queue. Tenants silently lost a high-intent follow-up.

**Root cause** — `productSearchService.deduplicateByProductId` kept only the single highest-scoring chunk per `productId`. For long product blobs, `Availability: Out of Stock` frequently landed in a non-winning chunk. Parsed `stockStatus` was `null`, `hasOosProduct` was `false`, and the OOS tag never fired. One instance of a class: **structured facts do not survive a chunk lottery**.

## Pillar → commit map

| Pillar | Commit | Summary |
|---|---|---|
| 0 · Hotfix telemetry | `155e5fa` | `lead.catalog_miss` warn + `scripts/backfill-oos-tags.ts` (idempotent, `--dry-run`, `--tenant-id`). |
| 1 · Authoritative catalog | `3bf191b` | `Product` Prisma model. `productSearchService` uses chunks only for ranking; structured fields come from `products`. Canonical header in LLM context. |
| 2 · Deterministic scoring | `1a3fd1e` | `LeadScorer.computeScore`. `score`+`scoreBreakdown` on Lead. Dashboard sorts/filters by score. |
| 3 · Signals + reducer | `fa87494` | `LeadSignal` + `LeadAuditLog`. 5 emitters (llm/regex/catalog/identity/meta). `LeadReducer.rebuild(conversationId)` reconciles by max confidence; `intent_oos` AND-gated across non-catalog + catalog sources. |
| 4 · Observability + review | `99941ab` | 50-fixture golden set. `LeadSignalMismatch` + shadow extractor. Admin review queue (approve/edit/reject + audit log). Webhook state machine + `Idempotency-Key`. |
| 5 · Hardening | `dfe82fc` | Per-tenant country code + scoring weights. `lastActivityAt` + daily decay worker. Webhook-dead → owner email. Full prom-client surface. Legacy capture path + `LEAD_REDUCER_ENABLED` flag deleted. |

## Architecture — before vs after

**Before**
```
chat turn  →  regex scan  →  LeadService.capture  →  leads row
           →  LLM extractor (sometimes)
           →  catalog search (chunk lottery)
                  ↓ parseProductFromChunk
                  ↓ silent null when Availability lands in a losing chunk
                  ↓ hasOosProduct = false
                  ↓ tag never added
                  ↓
            webhookPushed (bool)  →  single POST, no retries
```

**After**
```
chat turn  →  5 emitters (llm / regex / catalog / identity / meta)
                 ↓  write LeadSignal rows with content-hash dedup keys
           →  LeadReducer.rebuild(conversationId)
                 ↓  max-confidence reconciliation per field
                 ↓  intent_oos AND-gate: (llm|meta) ∧ catalog
                 ↓  LeadScorer (tenant-weighted, stale-multiplied)
                 ↓  upsert leads row  +  LeadAuditLog reducer_run
                 ↓
            webhookStatus state-machine:
              none → queued → delivered
                            ↘ failed_retrying → dead → email owner
            Idempotency-Key: lead-{id}-{retry}

Shadow extractor (runs in parallel, fire-and-forget):
   every turn → diff LLM vs regex per field → LeadSignalMismatch
   surfaced at GET /api/admin/lead-mismatches

Nightly decay worker:
   leads.lastActivityAt < now - 30d  →  recompute score with 0.5× multiplier
```

## Accuracy expectations (golden set, 50 fixtures, all green)

| Category | Fixtures | What it pins |
|---|---|---|
| contact | 8 | Plain email/phone captures; scorer additive weights. |
| bulk-b2b | 8 | Organization + bulkInquiry + quantity≥10 routes to b2b/high. |
| oos-notify | 6 | AND-gate: catalog confirms OOS AND visitor provides contact → `out_of_stock` tag fires. |
| hindi-hinglish | 6 | Code-switched conversations still produce valid signals. |
| wc-customer | 5 | Identity signals (confidence 1.0) outrank LLM for email/phone/name. |
| exit-intent | 5 | `exit_intent` meta signal + contact = `exitIntentWithContact` bump. |
| ambiguous | 5 | Low-confidence LLM lands warm/low or contact/normal, never high/urgent. |
| negative | 4 | No contact shared → no lead or warm/low. No false positives. |
| multi-turn | 3 | Signals accumulate across turns; final lead reflects union. |

Every fixture asserts `name / email / phone / organization / type / priority` exactly and `score` within a `[min, max]` range (bounded to pin scorer behavior without brittleness on edge rounding).

## Reconstructability guarantee

Every lead the system writes is derivable from its `LeadSignal` rows:

1. `LeadSignal` is append-only. Rows include `{ tenantId, conversationId, turnIndex, source, signalType, value, confidence, dedupKey, createdAt }`.
2. `LeadReducer.rebuild(conversationId)` is **pure** over the signal set + current tenant config. Same inputs → same outputs.
3. `scripts/lead-reducer-rebuild-all.ts --since <date>` replays any historical conversation. `--dry-run` prints what would change.
4. `LeadAuditLog` stores one `reducer_run` row per rebuild: signal count, reconciled fields, scoring breakdown.

If production ever disagrees with what the reducer produces from the stored signals, the reducer is authoritative — re-run it. There is no out-of-band mutation path left (the legacy `LeadService.capture` branch was removed in commit `dfe82fc`).

## Webhook SLO

Target: **≥99% of lead-capture webhooks delivered within 60 s of the first emission.**

Lifecycle (state machine):
```
none   →  queued   (enqueue)
queued →  delivered            (success)
queued →  failed_retrying      (attempt failed, more retries)
       →  dead                 (3 attempts exhausted)
```

- BullMQ retry: 3 attempts, exponential backoff from 1 s.
- `Idempotency-Key: lead-{leadId}-{retryCount}` header — tenants dedupe duplicate POSTs across retries.
- `leadWebhookDeliveryDuration_seconds{outcome}` histogram powers the SLO dashboard: `histogram_quantile(0.99, rate(lead_webhook_delivery_duration_seconds_bucket{outcome="delivered"}[5m])) < 60`.
- `dead` state triggers `webhookDeadAlertHandler` → email to the tenant's owner (existing `sendEmail` infra; SMTP env vars gate real send vs log).

## Score distribution (post-backfill, 18 leads)

```
<20    : 2
20-39  : 6
40-59  : 5
60-79  : 4
80+    : 1
```

Healthy spread — the bottom two are warm/low with no contact captured, the top one is a wcCustomer + organization + bulk inquiry. The scorer discriminates.

## Backfill runbook

Run in this order against a production-equivalent DB. All scripts are idempotent, all accept `--dry-run` and `--tenant-id`.

```
pnpm tsx scripts/backfill-products.ts         # hydrates new Product table from WC
pnpm tsx scripts/backfill-oos-tags.ts         # catches legacy leads missing out_of_stock
pnpm tsx scripts/backfill-lead-scores.ts      # populates score + scoreBreakdown + type/priority
pnpm tsx scripts/lead-reducer-rebuild-all.ts --since 30d   # rebuilds last 30 d from signals
```

## New observability surface

Metrics (prom-client, scraped at `/metrics`):
- `lead_captured_total{tenant_id, type, priority}`
- `lead_signal_emitted_total{tenant_id, source, signal_type}`
- `lead_reducer_rebuild_duration_seconds{tenant_id}` (histogram)
- `lead_webhook_delivery_duration_seconds{tenant_id, outcome}` (histogram)
- `lead_webhook_dead_total{tenant_id}`
- `lead_catalog_miss_total{tenant_id}`
- `lead_signal_mismatch_total{tenant_id, field}`

No `leadId` or `conversationId` labels anywhere — cardinality stays bounded by tenant count.

Admin endpoints:
- `GET /api/admin/leads/review` — unreviewed low-score or low-confidence leads.
- `PATCH /api/admin/leads/:id/review` — approve / edit / reject with audit log.
- `GET /api/admin/lead-mismatches` — shadow-extractor disagreements (filter by `field`, `since`).

Dashboard: `LeadReviewPage` cards with inline edit; `LeadsPage` gains Score + Webhook Status columns.

## Deleted

- `productSearchService.parseProductFromChunk`, `extractField`, `parsePrice`, `normalizeStockStatus`, `deduplicateByProductId` (the chunk lottery).
- `LeadService.promoteType`, `promotePriority`, and the `if/else` priority block in `chat.service.ts` (replaced by `LeadScorer`).
- `LEAD_REDUCER_ENABLED` env var and the legacy direct-capture `else` branch in `captureLeadIntel` (reducer is the only path).
- `Lead.webhookPushed` boolean (replaced by 4-field state machine).

## Verification

```
pnpm typecheck      # 5/5 green
pnpm test           # 680 server tests + 74 widget + 18 dashboard, 6 legacy skips
pnpm build          # all 4 packages green
```

Golden set runs as part of `pnpm test` — 52 tests (50 fixtures + 2 distribution sanity checks). Any future regression surfaces on `pnpm test` before merge.
