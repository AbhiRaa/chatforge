// Blended gpt-4o-mini rate: input $0.15/M + output $0.60/M mixed ~50/50.
// Rough directional estimate; actual cost depends on the tenant's model mix.
export const TOKEN_COST_PER_M_USD = 0.3;

export function estimateTokenCostUsd(tokens: number): number {
  return (tokens * TOKEN_COST_PER_M_USD) / 1_000_000;
}
