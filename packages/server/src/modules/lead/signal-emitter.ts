import { createHash } from 'node:crypto';

import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import { leadSignalEmittedTotal } from '../../middleware/metrics.js';
import type { LeadIntel } from '../chat/lead-intel.extractor.js';
import {
  validateEmail,
  validateName,
  validateOrganization,
  validatePhone,
} from '../chat/lead-intel.validators.js';

const logger = pino({ name: 'signal-emitter' });

/**
 * Signal taxonomy.
 *
 * A signal is a single piece of evidence about a lead, captured from one of
 * five sources. The downstream reducer reads all signals for a conversation
 * and deterministically rebuilds the Lead — so the emitter only needs to
 * record "what did I see", not "what should the Lead look like now".
 */
export type SignalSource = 'llm' | 'regex' | 'catalog' | 'identity' | 'meta';

export type SignalType =
  | 'email'
  | 'phone'
  | 'name'
  | 'org'
  | 'product'
  | 'intent_oos'
  | 'intent_bulk'
  | 'intent_exit'
  | 'intent_handoff';

export interface EmitContext {
  tenantId: string;
  conversationId: string;
  turnIndex: number;
}

interface PendingSignal {
  source: SignalSource;
  signalType: SignalType;
  value: Record<string, unknown>;
  confidence: number;
}

/**
 * Map the LLM's self-reported confidence tier to a numeric score.
 *
 * The LLM emits `high` / `medium` / `low`; downstream reducers compare floats,
 * so we fix the mapping here. Values are chosen so that LLM-high (0.9) just
 * edges out regex (0.8) — when both fire, the LLM wins on tiebreak.
 */
function llmConfidenceToScore(tier: LeadIntel['confidence']): number {
  if (tier === 'high') return 0.9;
  if (tier === 'medium') return 0.7;
  return 0.4;
}

/**
 * Deterministic content-hash dedup key.
 *
 * Re-running the emitter on the same turn (replay, retry, or manual trigger)
 * must produce identical keys so the `@@unique([conversationId, dedupKey])`
 * constraint collapses duplicates at the DB layer. SHA-256 truncated to 16
 * hex chars gives us 64 bits of entropy — plenty for per-conversation dedup.
 */
function makeDedupKey(
  signalType: SignalType,
  source: SignalSource,
  value: Record<string, unknown>,
): string {
  const hash = createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
  return `${signalType}:${source}:${hash}`;
}

async function insertSignals(ctx: EmitContext, signals: PendingSignal[]): Promise<number> {
  if (signals.length === 0) return 0;

  const data = signals.map((s) => ({
    tenantId: ctx.tenantId,
    conversationId: ctx.conversationId,
    turnIndex: ctx.turnIndex,
    source: s.source,
    signalType: s.signalType,
    value: s.value as object,
    confidence: s.confidence,
    dedupKey: makeDedupKey(s.signalType, s.source, s.value),
  }));

  try {
    const result = await getDatabase().leadSignal.createMany({
      data,
      skipDuplicates: true,
    });

    // Bump per-signal metric by mirroring the per-row (source, signalType)
    // distribution. We don't know which specific rows survived skipDuplicates,
    // but in the common case result.count === signals.length; in the partial-
    // dedup case we approximate by counting the first `result.count` rows. This
    // keeps cardinality bounded to (source × signalType) pairs.
    const surviving = Math.min(result.count, signals.length);
    for (let i = 0; i < surviving; i++) {
      const s = signals[i]!;
      leadSignalEmittedTotal.inc({
        tenant_id: ctx.tenantId,
        source: s.source,
        signal_type: s.signalType,
      });
    }

    // One structured log per emitter invocation (batched — never per signal).
    if (surviving > 0) {
      const bySource = signals[0]?.source ?? 'unknown';
      logger.info(
        {
          tenantId: ctx.tenantId,
          conversationId: ctx.conversationId,
          turnIndex: ctx.turnIndex,
          source: bySource,
          count: surviving,
        },
        'lead.signal_emitted',
      );
    }

    return result.count;
  } catch (err) {
    // P2002 = unique constraint violation. With skipDuplicates this should not
    // surface, but if Prisma ever changes behaviour we downgrade to debug and
    // swallow rather than bubbling — signal emission must never fail a chat.
    const code = (err as { code?: string } | null)?.code;
    if (code === 'P2002') {
      logger.debug(
        { conversationId: ctx.conversationId, turnIndex: ctx.turnIndex },
        'signal dedup constraint collision (ignored)',
      );
      return 0;
    }
    throw err;
  }
}

/**
 * Emit signals derived from LLM-extracted intel.
 *
 * Each non-null field (email/phone/name/org) goes through the corresponding
 * validator before emission — the LLM can hallucinate 11-digit phones or
 * malformed emails, and we'd rather record zero signals than a bad one.
 * Product interests and intent flags pass through without revalidation.
 * Confidence is derived from `intel.confidence` via `llmConfidenceToScore`.
 */
export async function emitLlmSignals(
  ctx: EmitContext,
  intel: LeadIntel | null,
): Promise<number> {
  if (!intel) return 0;

  if (intel.confidence === 'low') {
    logger.warn(
      {
        tenantId: ctx.tenantId,
        conversationId: ctx.conversationId,
        turnIndex: ctx.turnIndex,
      },
      'lead.llm.low_confidence',
    );
  }

  const confidence = llmConfidenceToScore(intel.confidence);
  const pending: PendingSignal[] = [];

  const email = validateEmail(intel.email);
  if (email) {
    pending.push({ source: 'llm', signalType: 'email', value: { email }, confidence });
  }

  const phone = validatePhone(intel.phone);
  if (phone) {
    pending.push({ source: 'llm', signalType: 'phone', value: { phone }, confidence });
  }

  const name = validateName(intel.name);
  if (name) {
    pending.push({ source: 'llm', signalType: 'name', value: { name }, confidence });
  }

  const org = validateOrganization(intel.organization);
  if (org) {
    pending.push({ source: 'llm', signalType: 'org', value: { org }, confidence });
  }

  for (const rawProduct of intel.productInterests ?? []) {
    const p = typeof rawProduct === 'string' ? rawProduct.trim() : '';
    if (!p) continue;
    pending.push({
      source: 'llm',
      signalType: 'product',
      value: { name: p },
      confidence,
    });
  }

  if (intel.intent?.outOfStockAsk) {
    pending.push({
      source: 'llm',
      signalType: 'intent_oos',
      value: { detected: true },
      confidence,
    });
  }
  if (intel.intent?.bulkInquiry) {
    pending.push({
      source: 'llm',
      signalType: 'intent_bulk',
      value: { detected: true },
      confidence,
    });
  }
  if (intel.intent?.exitIntent) {
    pending.push({
      source: 'llm',
      signalType: 'intent_exit',
      value: { detected: true },
      confidence,
    });
  }
  if (intel.intent?.humanHandoff) {
    pending.push({
      source: 'llm',
      signalType: 'intent_handoff',
      value: { detected: true },
      confidence,
    });
  }

  return insertSignals(ctx, pending);
}

/**
 * Emit signals from the deterministic regex scanner.
 *
 * Regex matches are strict-format checks — when they fire, we trust them at
 * 0.8 (a notch below LLM-high since regex can't disambiguate context). No
 * intent signals here: regex-derived intents flow through `emitMetaSignals`.
 */
export async function emitRegexSignals(
  ctx: EmitContext,
  scan: {
    email: string | null;
    phone: string | null;
    name: string | null;
    organization: string | null;
    productInterests: string[];
  },
): Promise<number> {
  const confidence = 0.8;
  const pending: PendingSignal[] = [];

  if (scan.email) {
    pending.push({
      source: 'regex',
      signalType: 'email',
      value: { email: scan.email },
      confidence,
    });
  }
  if (scan.phone) {
    pending.push({
      source: 'regex',
      signalType: 'phone',
      value: { phone: scan.phone },
      confidence,
    });
  }
  if (scan.name) {
    pending.push({
      source: 'regex',
      signalType: 'name',
      value: { name: scan.name },
      confidence,
    });
  }
  if (scan.organization) {
    pending.push({
      source: 'regex',
      signalType: 'org',
      value: { org: scan.organization },
      confidence,
    });
  }

  for (const raw of scan.productInterests ?? []) {
    const p = typeof raw === 'string' ? raw.trim() : '';
    if (!p) continue;
    pending.push({
      source: 'regex',
      signalType: 'product',
      value: { name: p },
      confidence,
    });
  }

  return insertSignals(ctx, pending);
}

/**
 * Emit the "catalog confirms out-of-stock" signal.
 *
 * The reducer enforces an AND rule: a lead is flagged as OOS only when the
 * *user asked about availability* AND the *catalog says out_of_stock/on_backorder*.
 * This emitter produces the catalog half at confidence 1.0 (authoritative).
 */
export async function emitCatalogSignals(
  ctx: EmitContext,
  input: {
    productResults: Array<{ id: string; name: string; stockStatus: string | null }>;
    oosIntent: boolean;
  },
): Promise<number> {
  if (!input.oosIntent) return 0;

  const oos = input.productResults.filter(
    (p) => p.stockStatus === 'out_of_stock' || p.stockStatus === 'on_backorder',
  );
  if (oos.length === 0) return 0;

  const signal: PendingSignal = {
    source: 'catalog',
    signalType: 'intent_oos',
    value: {
      productIds: oos.map((p) => p.id),
      productNames: oos.map((p) => p.name),
    },
    confidence: 1.0,
  };

  return insertSignals(ctx, [signal]);
}

/**
 * Emit identity signals from a matched WooCommerce customer record.
 *
 * When we match a chat visitor to a WooCommerce customer (by email/phone),
 * the WC record is authoritative — confidence 1.0. Phone gets re-validated
 * because WC can store free-form numbers that won't normalize cleanly.
 */
export async function emitIdentitySignals(
  ctx: EmitContext,
  customerData?: {
    wcCustomerId?: number;
    email?: string;
    firstName?: string;
    lastName?: string;
    phone?: string;
  },
): Promise<number> {
  if (!customerData) return 0;

  const pending: PendingSignal[] = [];

  if (customerData.email) {
    pending.push({
      source: 'identity',
      signalType: 'email',
      value: { email: customerData.email },
      confidence: 1.0,
    });
  }

  if (customerData.phone) {
    const normalized = validatePhone(customerData.phone);
    if (normalized) {
      pending.push({
        source: 'identity',
        signalType: 'phone',
        value: { phone: normalized },
        confidence: 1.0,
      });
    }
  }

  if (customerData.firstName) {
    const name = `${customerData.firstName}${
      customerData.lastName ? ' ' + customerData.lastName : ''
    }`.trim();
    if (name) {
      pending.push({
        source: 'identity',
        signalType: 'name',
        value: { name },
        confidence: 1.0,
      });
    }
  }

  return insertSignals(ctx, pending);
}

/**
 * Emit regex-derived intent signals.
 *
 * These are the "meta" path: when the LLM is unavailable or returns low
 * confidence, regex heuristics elsewhere in the pipeline still flag bulk /
 * exit / handoff / oos-ask intents, and those flags land here at 0.8.
 */
export async function emitMetaSignals(
  ctx: EmitContext,
  meta: {
    bulkInquiry: boolean;
    exitIntent: boolean;
    handoffRequested: boolean;
    oosAsk: boolean;
  },
): Promise<number> {
  const confidence = 0.8;
  const pending: PendingSignal[] = [];

  if (meta.bulkInquiry) {
    pending.push({
      source: 'meta',
      signalType: 'intent_bulk',
      value: { detected: true },
      confidence,
    });
  }
  if (meta.exitIntent) {
    pending.push({
      source: 'meta',
      signalType: 'intent_exit',
      value: { detected: true },
      confidence,
    });
  }
  if (meta.handoffRequested) {
    pending.push({
      source: 'meta',
      signalType: 'intent_handoff',
      value: { detected: true },
      confidence,
    });
  }
  if (meta.oosAsk) {
    pending.push({
      source: 'meta',
      signalType: 'intent_oos',
      value: { detected: true },
      confidence,
    });
  }

  return insertSignals(ctx, pending);
}
