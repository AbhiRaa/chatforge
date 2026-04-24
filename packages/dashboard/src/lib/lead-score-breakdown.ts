/**
 * Shared helpers for rendering `Lead.scoreBreakdown` in the dashboard.
 *
 * `scoreBreakdown` is the Json blob written by `packages/server/src/modules/
 * lead/lead-scorer.ts`. It stores both per-signal weights (name +5, email +15,
 * bulkInquiry +15, …) AND required bookkeeping fields (`subtotal`, `final`,
 * optional `lowConfidenceMultiplier` / `staleAgeMultiplier`). The bookkeeping
 * fields are valid numbers but must NOT render as signals — they're the
 * total-before-multipliers and total-after-multipliers, not contributions.
 *
 * Centralized here so ConversationDetail's LeadScoreCard and LeadReviewPage's
 * "Score breakdown" card stay visually identical and apply the same rules.
 * TODO-238 / TODO-239 / TODO-250.
 */

export const SCORE_METADATA_KEYS: ReadonlySet<string> = new Set([
  'subtotal',
  'final',
  'lowConfidenceMultiplier',
  'staleAgeMultiplier',
]);

/**
 * Turn a score-breakdown key into a human-readable label. Handles both
 * snake_case (legacy) and camelCase (current scorer output).
 * Examples: `bulkInquiry` → `bulk inquiry`, `wc_customer` → `wc customer`.
 */
export function prettifyBreakdownKey(raw: string): string {
  return raw
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
}

/**
 * Produce the sorted, filtered list of signal entries ready for rendering.
 * - Drops non-numeric values (defensive; Json blob is loosely typed)
 * - Drops metadata keys (`subtotal` / `final` / `*Multiplier`)
 * - Sorts by absolute value descending so biggest contributors render first
 *
 * Callers render every returned entry — no slice cap (TODO-239). The
 * underlying scorer emits at most ~11 signal keys per lead.
 */
export function getVisibleScoreSignals(
  breakdown: Record<string, number | undefined> | null | undefined,
): Array<[string, number]> {
  if (!breakdown) return [];
  return (
    Object.entries(breakdown).filter(
      ([k, v]) => typeof v === 'number' && !SCORE_METADATA_KEYS.has(k),
    ) as Array<[string, number]>
  ).sort(([, a], [, b]) => Math.abs(b) - Math.abs(a));
}
