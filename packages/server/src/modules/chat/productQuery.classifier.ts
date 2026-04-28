/**
 * TODO-262 Phase 2 — structured product query classifier.
 *
 * Pre-LLM intent router for range / sort / in-stock product queries.
 * The bot was returning wrong answers to questions like
 *   "show me a stethoscope above ₹20000"
 * because productSearch.service.ts sorts top-K cosine-similar chunks
 * by embedding score, not price. The classifier here detects the
 * structured-query shape from the visitor's message and emits a
 * `ProductQueryPlan`. The plan is then executed by
 * productQuery.service.ts against the canonical `products` table —
 * tenant-scoped, deterministic, sorted by the actual filter.
 *
 * Returns `null` when the message is not a structured product query
 * so chat.service.sendMessageStream falls through to the existing
 * RAG path.
 *
 * Phase 2 scope (per tracker adjudication):
 * - Canonical English numeric forms only (20000, 20,000, ₹20000,
 *   ₹20,000, Rs 20000, Rs. 20K, 20K, 20k).
 * - English-only first ship. Hindi/Hinglish + natural-language
 *   numbers (twenty thousand, bees hazaar) deferred to
 *   TODO-262-FOLLOWUP.
 * - Cap at 2 simultaneous filter signals; beyond that, return null
 *   and let the RAG hedge in buildSystemPrompt save the bot from
 *   asserting categorical absence.
 */

export type ProductQueryPlan =
  | { kind: 'price_above'; priceMin: number; categoryHint?: string; inStockOnly?: boolean }
  | { kind: 'price_below'; priceMax: number; categoryHint?: string; inStockOnly?: boolean }
  | { kind: 'price_between'; priceMin: number; priceMax: number; categoryHint?: string; inStockOnly?: boolean }
  | { kind: 'sort_desc'; sortBy: 'price' | 'sale_price'; categoryHint?: string }
  | { kind: 'sort_asc'; sortBy: 'price' | 'sale_price'; categoryHint?: string }
  | { kind: 'in_stock'; categoryHint?: string };

const ABOVE_TOKENS = ['above', 'more than', 'over', 'greater than', 'higher than'];
const BELOW_TOKENS = ['below', 'less than', 'under', 'cheaper than', 'lower than'];
// TODO-262-REGRESSION-FIX — `'premium'` was dropped 2026-04-29.
// Surgicalshoppe has ~30 product names containing the word "Premium"
// (e.g. "Premium 3M Littmann Classic III Stethoscope 5960").
// `indexOf` substring matching against `'premium'` was hitting those
// product names and routing them to sort_desc. Visitors who genuinely
// mean "show me premium options" can phrase as "most expensive" /
// "top of the line" / "highest priced" — already in this set.
const SORT_DESC_TOKENS = ['most expensive', 'priciest', 'highest priced', 'top of the line'];
const SORT_ASC_TOKENS = ['cheapest', 'lowest priced', 'budget'];
// TODO-262-REGRESSION-FIX — bare `'available'` dropped 2026-04-29.
// Matched too broadly: "is the support team available?" / "I want to
// know when this is available" / restock-notification phrasings.
// Two-word forms `'in stock'` and `'available now'` are precise.
const IN_STOCK_TOKENS = ['in stock', 'available now'];

const NOUN_HINTS = [
  'stethoscope', 'oximeter', 'thermometer', 'sphygmomanometer',
  'wheelchair', 'nebulizer', 'glucometer', 'monitor', 'device',
  'instrument', 'equipment', 'product',
];

/**
 * Parse a numeric form back to an integer rupee value. Returns null if
 * the token does not match a canonical English form. Tolerates ₹ / Rs /
 * Rs. prefixes, comma separators, and the K suffix (case-insensitive).
 */
function parseNumeric(raw: string): number | null {
  const cleaned = raw
    .replace(/\bRs\b\.?/gi, '') // strip "Rs" or "Rs." even when followed by whitespace
    .replace(/[₹,\s]/g, '')
    .trim();
  // Match: leading digits, optional 'k' suffix
  const m = cleaned.match(/^(\d+(?:\.\d+)?)(k)?$/i);
  if (!m) return null;
  const base = parseFloat(m[1]!);
  if (Number.isNaN(base) || base <= 0) return null;
  return m[2] ? Math.round(base * 1000) : Math.round(base);
}

/**
 * Extract the first numeric token after the supplied position in the
 * message. Used to lift the actual rupee value once we've matched a
 * trigger word like "above" or "under". Builds a fresh regex per
 * call to avoid `lastIndex` drift across invocations.
 */
function extractFirstNumberAfter(message: string, fromIndex: number): number | null {
  const tail = message.slice(fromIndex);
  const m = tail.match(/(?:₹\s*|Rs\.?\s*)?(\d{1,3}(?:,\d{3})+|\d+)(?:\s*[kK])?/);
  if (!m) return null;
  return parseNumeric(m[0]);
}

function findCategoryHint(message: string): string | undefined {
  const lower = message.toLowerCase();
  for (const hint of NOUN_HINTS) {
    if (lower.includes(hint)) return hint;
  }
  return undefined;
}

function indexOfFirst(message: string, tokens: readonly string[]): { token: string; index: number } | null {
  let best: { token: string; index: number } | null = null;
  for (const t of tokens) {
    const i = message.indexOf(t);
    if (i !== -1 && (best === null || i < best.index)) {
      best = { token: t, index: i };
    }
  }
  return best;
}

/**
 * TODO-262-REGRESSION-FIX — specific-product-reference guard.
 *
 * Returns true when the message looks like the visitor is naming a
 * specific product (model number, demonstrative + capitalized noun
 * phrase, or a long capitalized run). These messages are best
 * answered by the embed-sort vector match, not by a structured-
 * filter plan that would average over the catalog. Conservative —
 * prefer false negatives over false positives so genuinely
 * structured queries aren't blocked.
 *
 * Heuristics are language-agnostic at the regex level (digits +
 * Latin-script capitalization). Non-capitalized scripts (Hindi
 * Devanagari, etc.) will not trip the guard and continue to fall
 * through to RAG via the existing classifier-null path.
 */
function looksLikeSpecificProductReference(message: string): boolean {
  // Skip the model-number heuristic when the message has explicit
  // range context — "above Rs 20000" / "under 10000" / "between
  // 5K and 20K" — because then the digits ARE meant to be prices,
  // and "Rs 20000" would otherwise look like a Capitalized+digits
  // model-number shape.
  const hasRangeContext = /\b(?:above|over|under|below|between|from|more than|less than|greater than|cheaper than|higher than|lower than|to)\b/i.test(
    message,
  );

  // 1. Model-number adjacent to a Capitalized word, e.g. "Stethoscope
  //    5960", "Classic III 6155". A bare 4+ digit run on its own is
  //    NOT enough — prices share the digit shape. The adjacency
  //    requirement separates SKUs from monetary values, and the
  //    range-context guard above prevents Rs/INR + digits from
  //    counting as a model-number adjacency.
  if (!hasRangeContext) {
    if (/[A-Z][A-Za-z0-9]+\s+\d{4,}\b/.test(message)) return true;
    if (/\b\d{4,}\s+[A-Z][A-Za-z0-9]+/.test(message)) return true;
  }

  // 2. Specific-product demonstrative ("this"/"the"/"that") followed
  //    within 5 words by 2+ consecutive Capitalized tokens.
  //    Catches "I want this Premium 3M Littmann ..." even after
  //    'premium' was dropped from SORT_DESC_TOKENS — the demonstra-
  //    tive + caps signal is what actually marks specificity.
  if (
    /\b(?:this|the|that)\s+(?:\S+\s+){0,5}[A-Z][A-Za-z0-9]+\s+[A-Z][A-Za-z0-9]+/.test(message)
  ) {
    return true;
  }

  // 3. Long capitalized run: 3+ consecutive Capitalized or
  //    digit-containing tokens separated by spaces/hyphens. Catches
  //    standalone product references like "3M Littmann Classic III"
  //    or "Cardiology IV Stethoscope - Navy Rainbow".
  if (/[A-Z][A-Za-z0-9]+(?:[\s\-]+[A-Z][A-Za-z0-9]+){2,}/.test(message)) {
    return true;
  }

  return false;
}

/**
 * Classify a visitor message into a structured `ProductQueryPlan`,
 * or return null to fall through to RAG. Cap at 2 simultaneous
 * filter signals — anything denser is ambiguous enough that the
 * downstream LLM (with the partial-slice hedge in its system prompt)
 * is more likely to handle it gracefully than a forced regex match.
 */
export function classifyProductQuery(message: string): ProductQueryPlan | null {
  if (!message) return null;

  // TODO-262-REGRESSION-FIX — pre-filter specific-product references
  // (model numbers, demonstrative + caps, long caps run). The
  // structured-filter plan would average over the catalog; the
  // visitor wants this exact product, which the embed-sort vector
  // match handles correctly when reached.
  if (looksLikeSpecificProductReference(message)) return null;

  const lower = message.toLowerCase();

  // "between X and Y" / "from X to Y" — handle first because it has
  // two numbers and partially overlaps with "above" via "from".
  // Capturing groups (1) lo-number-with-optional-k, (2) hi-number-with-optional-k.
  // The number atom matches either a comma-grouped form (5,000 / 1,00,000) or a
  // bare digit run, plus an optional ₹ / Rs prefix and optional k suffix.
  const NUMBER_ATOM = '(?:₹\\s*|Rs\\.?\\s*)?[\\d,]+(?:\\s*k)?';
  const betweenMatch = lower.match(
    new RegExp(`(?:between|from)\\s+(${NUMBER_ATOM})\\s+(?:and|to)\\s+(${NUMBER_ATOM})`, 'i'),
  );
  if (betweenMatch) {
    const lo = parseNumeric(betweenMatch[1]!);
    const hi = parseNumeric(betweenMatch[2]!);
    if (lo !== null && hi !== null && lo < hi) {
      const inStock = IN_STOCK_TOKENS.some((t) => lower.includes(t));
      const hint = findCategoryHint(lower);
      return {
        kind: 'price_between',
        priceMin: lo,
        priceMax: hi,
        ...(hint ? { categoryHint: hint } : {}),
        ...(inStock ? { inStockOnly: true } : {}),
      };
    }
  }

  // Count distinct filter signals to enforce the cap of 2.
  const aboveHit = indexOfFirst(lower, ABOVE_TOKENS);
  const belowHit = indexOfFirst(lower, BELOW_TOKENS);
  const sortDescHit = indexOfFirst(lower, SORT_DESC_TOKENS);
  const sortAscHit = indexOfFirst(lower, SORT_ASC_TOKENS);
  const inStockHit = indexOfFirst(lower, IN_STOCK_TOKENS);

  let signalCount = 0;
  if (aboveHit) signalCount++;
  if (belowHit) signalCount++;
  if (sortDescHit) signalCount++;
  if (sortAscHit) signalCount++;
  if (inStockHit) signalCount++;
  if (signalCount > 2) return null;
  if (signalCount === 0) return null;

  const categoryHint = findCategoryHint(lower);
  const inStock = inStockHit !== null;

  // price_above
  if (aboveHit && !belowHit) {
    const n = extractFirstNumberAfter(message, aboveHit.index + aboveHit.token.length);
    if (n !== null) {
      return {
        kind: 'price_above',
        priceMin: n,
        ...(categoryHint ? { categoryHint } : {}),
        ...(inStock ? { inStockOnly: true } : {}),
      };
    }
  }

  // price_below
  if (belowHit && !aboveHit) {
    const n = extractFirstNumberAfter(message, belowHit.index + belowHit.token.length);
    if (n !== null) {
      return {
        kind: 'price_below',
        priceMax: n,
        ...(categoryHint ? { categoryHint } : {}),
        ...(inStock ? { inStockOnly: true } : {}),
      };
    }
  }

  // sort_desc — superlatives like "most expensive", "priciest"
  if (sortDescHit && !sortAscHit) {
    return {
      kind: 'sort_desc',
      sortBy: 'price',
      ...(categoryHint ? { categoryHint } : {}),
    };
  }

  // sort_asc — "cheapest", "budget"
  if (sortAscHit && !sortDescHit) {
    return {
      kind: 'sort_asc',
      sortBy: 'price',
      ...(categoryHint ? { categoryHint } : {}),
    };
  }

  // in_stock alone
  if (inStockHit && signalCount === 1) {
    return {
      kind: 'in_stock',
      ...(categoryHint ? { categoryHint } : {}),
    };
  }

  return null;
}
