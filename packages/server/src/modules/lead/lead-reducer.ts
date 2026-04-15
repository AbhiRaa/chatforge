import { generateId } from '@chatforge/core';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import {
  leadCapturedTotal,
  leadReducerRebuildDuration,
} from '../../middleware/metrics.js';
import {
  validateEmail,
  validateName,
  validateOrganization,
  validatePhone,
} from '../chat/lead-intel.validators.js';
import { computeScore, getTenantScoringWeights, type LlmConfidence } from './lead-scorer.js';
import { enqueueWebhook } from './webhook.worker.js';

const logger = pino({ name: 'lead-reducer' });

/**
 * Shape of a LeadSignal row we care about. We only select the fields the
 * reducer reads — the full Prisma type has relations we don't touch.
 */
interface SignalRow {
  id: string;
  source: string;
  signalType: string;
  turnIndex: number;
  confidence: number;
  value: unknown;
  createdAt: Date;
}

/**
 * Fields the reducer reconciles into the visible Lead row. Includes the
 * intermediate flags the scorer consumes so `captureLeadIntel`-style callers
 * can inspect what the reducer decided after the fact.
 */
interface ReconciledFields {
  email: string | null;
  phone: string | null;
  name: string | null;
  organization: string | null;
  productInterests: string[];
  wcCustomer: boolean;
  bulkInquiry: boolean;
  oosIntent: boolean;
  exitIntent: boolean;
  handoffRequested: boolean;
  tags: string[];
}

/**
 * Reconciler that rebuilds a Lead row from the canonical stream of signals.
 *
 * The reducer is the *only* writer on the signal-driven lead path. Emitters
 * record evidence; this class deterministically collapses the evidence into
 * a Lead. Deterministic reconciliation is critical — we need to be able to
 * replay signals (e.g. in the `lead-reducer-rebuild-all.ts` backfill) and
 * get byte-identical Lead rows every time.
 *
 * Never throws: chat streaming dispatches reducer runs fire-and-forget, and
 * a reducer failure must never propagate into the SSE pipeline.
 */
export class LeadReducer {
  async rebuild(
    tenantId: string,
    conversationId: string,
    visitorId?: string,
    webhookUrl?: string,
  ): Promise<import('@prisma/client').Lead | null> {
    // Only observe duration on the successful, non-early-exit path — started
    // here, ended once we have a lead to return.
    const endTimer = leadReducerRebuildDuration.startTimer({ tenant_id: tenantId });
    try {
      const db = getDatabase();

      const signals = (await db.leadSignal.findMany({
        where: { conversationId, tenantId },
        orderBy: [{ turnIndex: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          source: true,
          signalType: true,
          turnIndex: true,
          confidence: true,
          value: true,
          createdAt: true,
        },
      })) as SignalRow[];

      if (signals.length === 0) {
        return null;
      }

      const reconciled = reconcileSignals(signals);

      // Score using the reconciled identity + per-turn flags. `llmConfidence`
      // picks the mode across LLM signals so a single hallucination doesn't
      // pull the score down; fallback to 'high' if there were no LLM signals.
      const hasAnyContact =
        !!reconciled.email || !!reconciled.phone || !!reconciled.organization;
      const llmConfidence = modeLlmConfidence(signals);

      // Dedup: visitorId first (same visitor across conversations), then email.
      let existing = null as Awaited<ReturnType<typeof db.lead.findFirst>> | null;
      if (visitorId) {
        existing = await db.lead.findFirst({ where: { visitorId, tenantId } });
      }
      if (!existing && reconciled.email) {
        existing = await db.lead.findFirst({
          where: { email: reconciled.email, tenantId },
        });
      }

      // Resolve per-tenant scoring weight overrides from tenant.config JSON.
      // Missing tenant or malformed config falls through to defaults.
      let tenantWeights: ReturnType<typeof getTenantScoringWeights> = undefined;
      try {
        const tenant = await db.tenant.findUnique({
          where: { id: tenantId },
          select: { config: true },
        });
        tenantWeights = getTenantScoringWeights(tenant?.config);
      } catch (err) {
        logger.warn({ err, tenantId }, 'Failed to load tenant config for scoring weights');
      }

      // Stale-age: measured from the existing lead's lastActivityAt. This is
      // the first path that actually surfaces a live decay signal — prior
      // writes always passed 0.
      const staleAgeDays = existing?.lastActivityAt
        ? Math.max(
            0,
            Math.floor(
              (Date.now() - new Date(existing.lastActivityAt).getTime()) /
                (24 * 60 * 60 * 1000),
            ),
          )
        : 0;

      const scoring = computeScore(
        {
          email: reconciled.email,
          phone: reconciled.phone,
          name: reconciled.name,
          organization: reconciled.organization,
          wcCustomer: reconciled.wcCustomer,
          bulkInquiry: reconciled.bulkInquiry,
          quantity: null,
          oosWithContact: reconciled.oosIntent && hasAnyContact,
          productInterestCount: reconciled.productInterests.length,
          handoffRequested: reconciled.handoffRequested,
          exitIntentWithContact: reconciled.exitIntent && hasAnyContact,
          llmConfidence,
          staleAgeDays,
        },
        tenantWeights,
      );

      let lead: import('@prisma/client').Lead;
      let created = false;
      if (existing) {
        // Merge: never overwrite an existing non-null identity field with the
        // reducer's reconciled value (the reducer's view is per-conversation;
        // the Lead row is per-visitor and may already carry identity from an
        // earlier conversation).
        const mergedEmail = existing.email ?? reconciled.email;
        const mergedPhone = existing.phone ?? reconciled.phone;
        const mergedName = existing.name ?? reconciled.name;
        const mergedOrg = existing.organization ?? reconciled.organization;
        const mergedProducts = unionLower(
          existing.productInterests ?? [],
          reconciled.productInterests,
        );
        const mergedTags = unionLower(existing.tags ?? [], reconciled.tags);

        lead = await db.lead.update({
          where: { id: existing.id },
          data: {
            conversationId,
            email: mergedEmail,
            phone: mergedPhone,
            name: mergedName,
            organization: mergedOrg,
            productInterests: mergedProducts,
            tags: mergedTags,
            interestedProduct: existing.interestedProduct ?? mergedProducts[0] ?? null,
            ...(visitorId && !existing.visitorId ? { visitorId } : {}),
            type: scoring.type as string,
            priority: scoring.priority as string,
            score: scoring.score,
            scoreBreakdown: scoring.breakdown as unknown as object,
            lastActivityAt: new Date(),
          },
        });
      } else {
        lead = await db.lead.create({
          data: {
            id: generateId(),
            tenantId,
            conversationId,
            visitorId: visitorId ?? null,
            email: reconciled.email,
            phone: reconciled.phone,
            name: reconciled.name,
            organization: reconciled.organization,
            productInterests: reconciled.productInterests,
            tags: reconciled.tags,
            interestedProduct: reconciled.productInterests[0] ?? null,
            source: 'chat',
            type: scoring.type as string,
            priority: scoring.priority as string,
            score: scoring.score,
            scoreBreakdown: scoring.breakdown as unknown as object,
            lastActivityAt: new Date(),
          },
        });
        created = true;
      }

      // Audit log — records the reducer run so we can reconstruct what each
      // rebuild saw even after the lead is mutated by a later run.
      try {
        await db.leadAuditLog.create({
          data: {
            id: generateId(),
            tenantId,
            conversationId,
            action: 'reducer_run',
            payload: {
              leadId: lead.id,
              signalCount: signals.length,
              reconciledFields: reconciled as unknown as object,
              score: scoring.score,
              breakdown: scoring.breakdown as unknown as object,
              created,
            } as unknown as object,
          },
        });
      } catch (err) {
        logger.warn({ err, conversationId }, 'Failed to write lead audit log entry');
      }

      // Metric + structured log for the reducer upsert. Fire before the webhook
      // enqueue so the counter bumps even if the webhook call throws.
      try {
        leadCapturedTotal.inc({
          tenant_id: tenantId,
          type: scoring.type as string,
          priority: scoring.priority as string,
        });
      } catch (metricErr) {
        logger.warn({ err: metricErr, tenantId }, 'leadCapturedTotal inc failed');
      }
      logger.info(
        {
          tenantId,
          conversationId,
          leadId: lead.id,
          created,
          type: scoring.type,
          priority: scoring.priority,
          score: scoring.score,
        },
        'lead.captured',
      );

      // Webhook: only enqueue on the create transition — webhook partners
      // expect one POST per lead. The worker advances the lifecycle column
      // `webhookStatus` (none → queued → delivered | failed_retrying | dead);
      // we do not touch that column here.
      if (created && webhookUrl) {
        try {
          await enqueueWebhook({
            leadId: lead.id,
            webhookUrl,
            lead: {
              id: lead.id,
              email: lead.email,
              name: lead.name,
              organization: lead.organization,
              phone: lead.phone,
              interestedProduct: lead.interestedProduct,
              type: lead.type,
              priority: lead.priority,
              tags: lead.tags,
              productInterests: lead.productInterests,
              visitorId: lead.visitorId,
              score: scoring.score,
              scoreBreakdown: scoring.breakdown,
            },
          });
        } catch (err) {
          logger.error(
            { err, leadId: lead.id, webhookUrl },
            'Failed to enqueue webhook from reducer',
          );
        }
      }

      endTimer();
      return lead;
    } catch (err) {
      // NEVER throw out to the caller — chat streaming must be unaffected.
      logger.error({ err, conversationId, tenantId }, 'lead.reducer.failure');
      return null;
    }
  }
}

// ---------- internals ----------

function reconcileSignals(signals: SignalRow[]): ReconciledFields {
  const bySignalType = <T extends string>(type: T) =>
    signals.filter((s) => s.signalType === type);

  const email = pickHighestConfidenceScalar(bySignalType('email'), (v) => {
    const raw = (v as { email?: string }).email;
    return validateEmail(raw);
  });

  const phone = pickHighestConfidenceScalar(bySignalType('phone'), (v) => {
    const raw = (v as { phone?: string }).phone;
    return validatePhone(raw);
  });

  // NAME tiebreak: LLM (confidence >= 0.7) outranks regex (0.8).
  const name = pickName(bySignalType('name'));

  // ORG: identity=1.0 > llm-high=0.9 > regex=0.8 > llm-med=0.7 > llm-low=0.4.
  // Straight max-by-confidence is correct by construction — but validate first.
  const organization = pickHighestConfidenceScalar(bySignalType('org'), (v) => {
    const raw = (v as { org?: string; organization?: string }).org ??
      (v as { organization?: string }).organization;
    return validateOrganization(raw);
  });

  const productInterests = reconcileProductInterests(bySignalType('product'));

  // Intent flags: OR across any non-empty intent signal.
  const bulkInquiry = bySignalType('intent_bulk').length > 0;
  const exitIntent = bySignalType('intent_exit').length > 0;
  const handoffRequested = bySignalType('intent_handoff').length > 0;

  // OOS requires BOTH a non-catalog signal (user asked) AND a catalog signal
  // (product confirmed OOS). This is the "5870 bug" fix: previously a user
  // asking about a catalog-OOS product produced only one of the two sides,
  // silently dropping the lead flag.
  const oosSignals = bySignalType('intent_oos');
  const hasNonCatalogOos = oosSignals.some((s) => s.source !== 'catalog');
  const hasCatalogOos = oosSignals.some((s) => s.source === 'catalog');
  const oosIntent = hasNonCatalogOos && hasCatalogOos;

  // WC customer identity is authoritative: set iff there's an identity-sourced
  // email signal.
  const wcCustomer = bySignalType('email').some((s) => s.source === 'identity');

  const tags: string[] = [];
  if (bulkInquiry) tags.push('bulk_inquiry');
  if (oosIntent) tags.push('out_of_stock');
  if (exitIntent) tags.push('exit_intent');

  return {
    email,
    phone,
    name,
    organization,
    productInterests,
    wcCustomer,
    bulkInquiry,
    oosIntent,
    exitIntent,
    handoffRequested,
    tags,
  };
}

/**
 * Pick the most-recent, highest-confidence scalar value passing `extract`.
 * Ties in confidence break on `turnIndex desc` (most recent turn wins).
 */
function pickHighestConfidenceScalar(
  rows: SignalRow[],
  extract: (value: unknown) => string | null,
): string | null {
  let best: { value: string; confidence: number; turnIndex: number } | null = null;
  for (const row of rows) {
    const value = extract(row.value);
    if (!value) continue;
    if (
      !best ||
      row.confidence > best.confidence ||
      (row.confidence === best.confidence && row.turnIndex > best.turnIndex)
    ) {
      best = { value, confidence: row.confidence, turnIndex: row.turnIndex };
    }
  }
  return best?.value ?? null;
}

/**
 * Name reconciliation with the LLM-outranks-regex rule.
 *
 * Problem: LLM name confidence is 0.9/0.7/0.4, regex is 0.8. The spec wants
 * any LLM signal with confidence >= 0.7 to outrank regex, even though 0.7 < 0.8
 * numerically. So we partition: if any LLM signal passes the threshold, pick
 * the best among them; otherwise fall back to the global max.
 */
function pickName(rows: SignalRow[]): string | null {
  const extract = (v: unknown) => validateName((v as { name?: string }).name);

  const llmStrong = rows.filter((r) => r.source === 'llm' && r.confidence >= 0.7);
  if (llmStrong.length > 0) {
    return pickHighestConfidenceScalar(llmStrong, extract);
  }
  return pickHighestConfidenceScalar(rows, extract);
}

function reconcileProductInterests(rows: SignalRow[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const row of rows) {
    const raw = (row.value as { name?: string }).name;
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out.sort();
}

/**
 * Pick the mode `LlmConfidence` across all LLM-sourced signals. Falls back to
 * `'high'` when there are no LLM signals (regex/catalog/identity-only path:
 * no confidence penalty).
 */
function modeLlmConfidence(signals: SignalRow[]): LlmConfidence {
  const counts: Record<LlmConfidence, number> = { high: 0, medium: 0, low: 0 };
  for (const s of signals) {
    if (s.source !== 'llm') continue;
    if (s.confidence >= 0.85) counts.high++;
    else if (s.confidence >= 0.6) counts.medium++;
    else counts.low++;
  }
  const total = counts.high + counts.medium + counts.low;
  if (total === 0) return 'high';
  // ties broken high > medium > low
  if (counts.high >= counts.medium && counts.high >= counts.low) return 'high';
  if (counts.medium >= counts.low) return 'medium';
  return 'low';
}

function unionLower(a: string[], b: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of [...a, ...b]) {
    if (typeof v !== 'string') continue;
    const trimmed = v.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key === v.toLowerCase() ? key : v);
  }
  return out;
}
