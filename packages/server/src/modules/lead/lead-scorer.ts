/**
 * Deterministic lead scorer. Pure functions, no I/O. The reducer and
 * LeadService call `computeScore` and write `score` + `scoreBreakdown`
 * onto the Lead row. Dashboard sorts and filters use this score as
 * the single source of truth — the prior promoteType/promotePriority
 * ladder is gone.
 */

export type LeadType = 'warm' | 'contact' | 'customer' | 'b2b' | 'rejected';
export type LeadPriority = 'low' | 'normal' | 'high' | 'urgent';
export type LlmConfidence = 'high' | 'medium' | 'low';

export interface ScoreInput {
  /** Validated email (E.164/trimmed/lowercased by lead-intel.validators). null if invalid/absent. */
  email: string | null;
  phone: string | null;
  name: string | null;
  organization: string | null;
  /** True iff we matched a WooCommerce customer (authoritative customer identity). */
  wcCustomer: boolean;
  bulkInquiry: boolean;
  /** Quantity the user mentioned wanting, if any. */
  quantity: number | null;
  /** User is asking about an OOS product AND the catalog confirms it's OOS AND we captured a contact. */
  oosWithContact: boolean;
  /** Distinct products the user showed interest in. Scored per-item, capped. */
  productInterestCount: number;
  /** User explicitly asked to talk to a human/agent. */
  handoffRequested: boolean;
  /** User showed exit intent AND we captured a contact (last-chance signal). */
  exitIntentWithContact: boolean;
  /** Extractor's self-assessed confidence. 'low' triggers a 0.85× multiplier. */
  llmConfidence: LlmConfidence;
  /** Days since the lead's last signal — >30 triggers a 0.5× decay multiplier. */
  staleAgeDays: number;
}

export interface ScoreBreakdown {
  email?: number;
  phone?: number;
  name?: number;
  organization?: number;
  wcCustomer?: number;
  bulkInquiry?: number;
  quantityBulk?: number;
  oosWithContact?: number;
  productInterest?: number;
  handoffRequested?: number;
  exitIntentWithContact?: number;
  subtotal: number;
  lowConfidenceMultiplier?: number;
  staleAgeMultiplier?: number;
  final: number;
}

export interface ScoreOutput {
  score: number;
  breakdown: ScoreBreakdown;
  type: LeadType;
  priority: LeadPriority;
}

export const WEIGHTS = {
  email: 15,
  phone: 20,
  name: 5,
  organization: 20,
  wcCustomer: 25,
  bulkInquiry: 15,
  quantityBulk: 10,
  oosWithContact: 20,
  productInterestEach: 5,
  productInterestCap: 15,
  handoffRequested: 20,
  exitIntentWithContact: 5,
} as const;

export type ScoringWeights = Partial<Record<keyof typeof WEIGHTS, number>>;

/**
 * Parse and sanitize tenant-scoped scoring weights from the tenant's untyped
 * `config Json` column. Unknown keys are dropped; each value must be a finite,
 * non-negative number. Returns `undefined` when there's no override.
 */
export function getTenantScoringWeights(tenantConfig: unknown): ScoringWeights | undefined {
  if (!tenantConfig || typeof tenantConfig !== 'object') return undefined;
  const raw = (tenantConfig as { scoringWeights?: unknown }).scoringWeights;
  if (!raw || typeof raw !== 'object') return undefined;

  const out: ScoringWeights = {};
  for (const key of Object.keys(WEIGHTS) as Array<keyof typeof WEIGHTS>) {
    const v = (raw as Record<string, unknown>)[key];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      out[key] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function computeScore(input: ScoreInput, weights?: ScoringWeights): ScoreOutput {
  const w = { ...WEIGHTS, ...(weights ?? {}) };
  const b: ScoreBreakdown = { subtotal: 0, final: 0 };
  let subtotal = 0;

  if (input.email) {
    b.email = w.email;
    subtotal += w.email;
  }
  if (input.phone) {
    b.phone = w.phone;
    subtotal += w.phone;
  }
  if (input.name) {
    b.name = w.name;
    subtotal += w.name;
  }
  if (input.organization) {
    b.organization = w.organization;
    subtotal += w.organization;
  }
  if (input.wcCustomer) {
    b.wcCustomer = w.wcCustomer;
    subtotal += w.wcCustomer;
  }
  if (input.bulkInquiry) {
    b.bulkInquiry = w.bulkInquiry;
    subtotal += w.bulkInquiry;
  }
  if (input.quantity != null && input.quantity >= 10) {
    b.quantityBulk = w.quantityBulk;
    subtotal += w.quantityBulk;
  }
  if (input.oosWithContact) {
    b.oosWithContact = w.oosWithContact;
    subtotal += w.oosWithContact;
  }
  if (input.productInterestCount > 0) {
    const productPts = Math.min(
      input.productInterestCount * w.productInterestEach,
      w.productInterestCap,
    );
    b.productInterest = productPts;
    subtotal += productPts;
  }
  if (input.handoffRequested) {
    b.handoffRequested = w.handoffRequested;
    subtotal += w.handoffRequested;
  }
  if (input.exitIntentWithContact) {
    b.exitIntentWithContact = w.exitIntentWithContact;
    subtotal += w.exitIntentWithContact;
  }

  b.subtotal = subtotal;
  let final = subtotal;

  if (input.llmConfidence === 'low') {
    // 0.85 (was 0.7): the 30-day review found 65% of leads tripped this
    // multiplier — a 30% cut crushed the whole middle of the distribution
    // and was a main reason no lead reached high/urgent. A 15% nudge still
    // signals lower confidence without flattening genuine intent.
    b.lowConfidenceMultiplier = 0.85;
    final = final * 0.85;
  }
  if (input.staleAgeDays > 30) {
    b.staleAgeMultiplier = 0.5;
    final = final * 0.5;
  }

  const score = Math.round(final);
  b.final = score;

  return {
    score,
    breakdown: b,
    type: deriveType(score, input),
    priority: derivePriority(score),
  };
}

function deriveType(score: number, input: ScoreInput): LeadType {
  if (input.wcCustomer) return 'customer';
  if (input.organization || input.bulkInquiry) return 'b2b';
  if (score >= 40) return 'contact';
  return 'warm';
}

function derivePriority(score: number): LeadPriority {
  // Thresholds lowered (urgent 80→70, high 60→50) after the 30-day review:
  // with the real weight distribution, individual high-intent leads top out
  // ~60-70 (full contact + product interest + handoff/OOS), so urgent (80+)
  // was structurally unreachable without B2B/customer weights and high (60+)
  // captured almost nothing. New ladder makes both tiers reachable and
  // meaningful: high = engaged + contactable; urgent = multi-signal hot lead.
  if (score >= 70) return 'urgent';
  if (score >= 50) return 'high';
  if (score >= 20) return 'normal';
  return 'low';
}
