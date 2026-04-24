export interface ModelRate {
  input: number;
  output: number;
}

export const OPENAI_RATES: Record<string, ModelRate> = {
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-4o': { input: 2.5, output: 10 },
};

export const DEFAULT_MODEL = 'gpt-4o-mini';

// Blended fallback — applied only when a row has totalTokens > 0 but no
// input/output split (pre-22-Apr-2026 historical rows). Keep in sync with
// DEFAULT_MODEL's mid-point so historical trendlines stay plausible.
export const TOKEN_COST_PER_M_USD =
  (OPENAI_RATES[DEFAULT_MODEL]!.input + OPENAI_RATES[DEFAULT_MODEL]!.output) / 2;

export function estimateTokenCostUsd(tokens: number): number {
  return (tokens * TOKEN_COST_PER_M_USD) / 1_000_000;
}

interface CostInput {
  model?: string;
  inputTokens: number;
  outputTokens: number;
  /** Legacy blended total used only when split is 0/0 but total > 0. */
  totalTokens?: number;
}

/**
 * Compute USD cost with per-token-type rates. Falls back to the blended
 * TOKEN_COST_PER_M_USD when no split is available (historical pre-cutover
 * rows) so the dashboard still shows a non-zero cost for those days.
 */
export function calculateCost({
  model = DEFAULT_MODEL,
  inputTokens,
  outputTokens,
  totalTokens,
}: CostInput): number {
  const rates = OPENAI_RATES[model] ?? OPENAI_RATES[DEFAULT_MODEL]!;
  const splitTotal = inputTokens + outputTokens;

  if (splitTotal === 0 && totalTokens && totalTokens > 0) {
    return estimateTokenCostUsd(totalTokens);
  }

  return (inputTokens * rates.input + outputTokens * rates.output) / 1_000_000;
}
