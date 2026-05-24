import { describe, it, expect } from 'vitest';
import { classifyProductQuery } from '../productQuery.classifier.js';

describe('classifyProductQuery — TODO-262 Phase 2 router', () => {
  describe('numeric forms — canonical English only', () => {
    it.each([
      ['stethoscope above 20000', 20000],
      ['stethoscope above 20,000', 20000],
      ['stethoscope above ₹20000', 20000],
      ['stethoscope above ₹20,000', 20000],
      ['stethoscope above Rs 20000', 20000],
      ['stethoscope above Rs. 20K', 20000],
      ['stethoscope above 20K', 20000],
      ['stethoscope above 20k', 20000],
    ])('parses %s → priceMin=%i', (input, expected) => {
      const plan = classifyProductQuery(input);
      expect(plan).toMatchObject({ kind: 'price_above', priceMin: expected });
    });
  });

  describe('out of scope numeric forms — must return null and fall through', () => {
    it.each([
      'stethoscope above twenty thousand',
      'stethoscope above twenty K',
      'bees hazaar se zyada wala stethoscope', // Hindi
      'paanch hazaar se zyada stethoscope', // Hindi
    ])('returns null for %s', (input) => {
      expect(classifyProductQuery(input)).toBeNull();
    });
  });

  describe('price_above', () => {
    it('matches "above"', () => {
      expect(classifyProductQuery('stethoscope above 20000')).toMatchObject({
        kind: 'price_above',
        priceMin: 20000,
        categoryHint: 'stethoscope',
      });
    });

    it('matches "more than"', () => {
      expect(classifyProductQuery('oximeter more than 5000')).toMatchObject({
        kind: 'price_above',
        priceMin: 5000,
        categoryHint: 'oximeter',
      });
    });

    it('matches "over"', () => {
      expect(classifyProductQuery('any thermometer over ₹2000')).toMatchObject({
        kind: 'price_above',
        priceMin: 2000,
        categoryHint: 'thermometer',
      });
    });

    it('matches "greater than"', () => {
      expect(classifyProductQuery('product greater than 1000')).toMatchObject({
        kind: 'price_above',
        priceMin: 1000,
      });
    });

    it('captures categoryHint when available', () => {
      const plan = classifyProductQuery('show me a stethoscope above ₹20000');
      expect(plan).toMatchObject({
        kind: 'price_above',
        categoryHint: 'stethoscope',
      });
    });

    it('omits categoryHint when no noun is present', () => {
      const plan = classifyProductQuery('something above 10000');
      expect(plan?.kind).toBe('price_above');
      expect((plan as { categoryHint?: string }).categoryHint).toBeUndefined();
    });
  });

  describe('price_below', () => {
    it('matches "below"', () => {
      expect(classifyProductQuery('stethoscope below 5000')).toMatchObject({
        kind: 'price_below',
        priceMax: 5000,
        categoryHint: 'stethoscope',
      });
    });

    it('matches "less than"', () => {
      expect(classifyProductQuery('thermometer less than ₹2000')).toMatchObject({
        kind: 'price_below',
        priceMax: 2000,
      });
    });

    it('matches "under"', () => {
      expect(classifyProductQuery('oximeter under 3000')).toMatchObject({
        kind: 'price_below',
        priceMax: 3000,
      });
    });
  });

  describe('price_between', () => {
    it('matches "between X and Y"', () => {
      expect(classifyProductQuery('stethoscope between 5000 and 20000')).toMatchObject({
        kind: 'price_between',
        priceMin: 5000,
        priceMax: 20000,
        categoryHint: 'stethoscope',
      });
    });

    it('matches "from X to Y"', () => {
      expect(classifyProductQuery('thermometer from ₹1000 to ₹5000')).toMatchObject({
        kind: 'price_between',
        priceMin: 1000,
        priceMax: 5000,
      });
    });

    it('handles K suffix on both endpoints', () => {
      expect(classifyProductQuery('between 5K and 20K')).toMatchObject({
        kind: 'price_between',
        priceMin: 5000,
        priceMax: 20000,
      });
    });

    it('returns null when lo >= hi', () => {
      expect(classifyProductQuery('between 20000 and 5000')).toBeNull();
    });
  });

  describe('sort_desc — superlatives', () => {
    // TODO-262-REGRESSION-FIX — 'premium' dropped from SORT_DESC_TOKENS
    // (it collided with product names like "Premium 3M Littmann ..."
    // — see audit 2026-04-28). Existing alternatives still match.
    it.each([
      'show me your most expensive stethoscope',
      'priciest oximeter',
      'highest priced thermometer',
      'top of the line equipment',
    ])('classifies "%s" as sort_desc', (input) => {
      expect(classifyProductQuery(input)).toMatchObject({
        kind: 'sort_desc',
        sortBy: 'price',
      });
    });

    it('TODO-262-REGRESSION-FIX: bare "premium" no longer triggers sort_desc', () => {
      // The visitor saying "something premium" now falls through to
      // RAG / embed-sort. That's the right call — a one-word adjective
      // isn't enough signal to commit to a deterministic sort. The
      // few visitors who genuinely mean it can phrase as "most
      // expensive" / "top of the line".
      expect(classifyProductQuery('something premium')).toBeNull();
      expect(classifyProductQuery('I want premium quality')).toBeNull();
    });

    it('captures categoryHint', () => {
      expect(classifyProductQuery('most expensive stethoscope')).toMatchObject({
        kind: 'sort_desc',
        sortBy: 'price',
        categoryHint: 'stethoscope',
      });
    });
  });

  describe('sort_asc — minimums', () => {
    it.each([
      'cheapest stethoscope',
      'lowest priced oximeter',
      'budget thermometer',
    ])('classifies "%s" as sort_asc', (input) => {
      expect(classifyProductQuery(input)).toMatchObject({
        kind: 'sort_asc',
        sortBy: 'price',
      });
    });

    it('captures categoryHint', () => {
      expect(classifyProductQuery('cheapest stethoscope')).toMatchObject({
        kind: 'sort_asc',
        categoryHint: 'stethoscope',
      });
    });
  });

  describe('in_stock alone', () => {
    it('matches "in stock"', () => {
      expect(classifyProductQuery('which stethoscopes are in stock')).toMatchObject({
        kind: 'in_stock',
        categoryHint: 'stethoscope',
      });
    });

    it('matches "available now"', () => {
      expect(classifyProductQuery('any oximeter available now')).toMatchObject({
        kind: 'in_stock',
        categoryHint: 'oximeter',
      });
    });

    it('TODO-262-REGRESSION-FIX: bare "available" no longer triggers in_stock', () => {
      // Bare 'available' was matching too widely: "is the support
      // team available?", "is this available?", "I want to know when
      // this is available", restock-notification phrasings, etc.
      // Two-word forms ('in stock', 'available now') stay precise.
      expect(classifyProductQuery('I want to know when this is available')).toBeNull();
      expect(classifyProductQuery('is the support team available')).toBeNull();
      expect(classifyProductQuery('what stethoscopes are available')).toBeNull();
    });
  });

  describe('combined filters within cap', () => {
    it('price_above + in_stock = inStockOnly: true', () => {
      expect(classifyProductQuery('stethoscope above ₹5000 in stock')).toMatchObject({
        kind: 'price_above',
        priceMin: 5000,
        categoryHint: 'stethoscope',
        inStockOnly: true,
      });
    });

    it('price_below + in_stock = inStockOnly: true', () => {
      expect(classifyProductQuery('thermometer under 3000 in stock')).toMatchObject({
        kind: 'price_below',
        priceMax: 3000,
        inStockOnly: true,
      });
    });

    it('price_between + in_stock', () => {
      expect(classifyProductQuery('between 5000 and 20000 in stock')).toMatchObject({
        kind: 'price_between',
        priceMin: 5000,
        priceMax: 20000,
        inStockOnly: true,
      });
    });
  });

  describe('filter cap — > 2 signals returns null', () => {
    it('cheapest + above + in stock + under = 4 signals → null', () => {
      // Adjudicated cap: "cheapest stethoscope above ₹5000 in stock under ₹20000"
      expect(
        classifyProductQuery('cheapest stethoscope above ₹5000 in stock under ₹20000'),
      ).toBeNull();
    });

    it('above + below = ambiguous → null', () => {
      expect(classifyProductQuery('stethoscope above 5000 and below 20000')).toBeNull();
    });
  });

  describe('non-product / non-structured queries', () => {
    it.each([
      'what is your return policy',
      'how do I track my order',
      'hello there',
      'do you ship to mumbai',
      'what are your office hours',
      '',
    ])('returns null for %s', (input) => {
      expect(classifyProductQuery(input)).toBeNull();
    });

    it('returns null for product mention without filter', () => {
      // Bare "stethoscope" has no range/sort/stock signal — falls through to RAG.
      expect(classifyProductQuery('stethoscope')).toBeNull();
    });
  });

  // -------------------------------------------------------------------
  // TODO-262-REGRESSION-FIX — specific-product-reference guard.
  // Catches messages naming a specific product (model number adjacent
  // to caps, demonstrative + caps, long caps run). These fall through
  // to embed-sort vector match instead of being averaged over the
  // catalog by a structured-filter plan.
  // -------------------------------------------------------------------
  describe('specific-product-reference guard', () => {
    it('model number adjacent to a capitalized word → null', () => {
      // The user's reported phrasings (audit 2026-04-28).
      expect(
        classifyProductQuery(
          'I want to buy this Premium 3M Littmann Classic III Stethoscope – Plum Mirror Chestpiece, Pink Stem 5960, can you please check',
        ),
      ).toBeNull();
      expect(
        classifyProductQuery(
          'I want this Premium 3M Littmann Classic III Stethoscope – Plum Mirror Chestpiece, Pink Stem 5960',
        ),
      ).toBeNull();
      expect(
        classifyProductQuery(
          'Describe Premium 3M Littmann Classic III Stethoscope – Plum Mirror Chestpiece, Pink Stem 5960',
        ),
      ).toBeNull();
    });

    it('demonstrative + capitalized noun phrase → null', () => {
      expect(classifyProductQuery('I want this Premium 3M Littmann')).toBeNull();
      expect(classifyProductQuery('tell me about the Cardiology IV Stethoscope')).toBeNull();
      expect(classifyProductQuery('explain that Omron NE Nebulizer')).toBeNull();
    });

    it('long capitalized run → null', () => {
      expect(classifyProductQuery('3M Littmann Classic III')).toBeNull();
      expect(classifyProductQuery('Cardiology IV Stethoscope Navy')).toBeNull();
    });

    it('legitimate range queries still match (digit guard does not over-fire)', () => {
      // 4+ digit runs in price contexts must NOT trip the model-
      // number guard — adjacency to a capitalized word is the
      // separator. Bare digits in a range query stay structured.
      expect(classifyProductQuery('stethoscope above 20000')).toMatchObject({
        kind: 'price_above',
        priceMin: 20000,
      });
      expect(classifyProductQuery('stethoscope above ₹20000')).toMatchObject({
        kind: 'price_above',
        priceMin: 20000,
      });
      expect(classifyProductQuery('between 5000 and 10000')).toMatchObject({
        kind: 'price_between',
      });
      expect(classifyProductQuery('stethoscope under 10000')).toMatchObject({
        kind: 'price_below',
      });
    });

    it('bare model-number-only queries fall through too', () => {
      // No structured filter to apply; embed-sort handles it.
      // (A bare "5960" has 4+ digits but no capital adjacency, so
      // the guard wouldn't trip on it — the regular classifier
      // returns null because no signal tokens match.)
      expect(classifyProductQuery('5960')).toBeNull();
      expect(classifyProductQuery('what about 5960')).toBeNull();
    });

    it('uppercase brand + digit (3M, 5960) is caught', () => {
      // "3M" by itself has only 2 alphanumerics so it can't satisfy
      // the long-caps-run heuristic. But "3M Littmann Classic III"
      // is 4 caps tokens → caught.
      expect(classifyProductQuery('3M Littmann Classic')).toBeNull();
      expect(classifyProductQuery('Show me 3M Littmann Classic')).toBeNull();
    });

    it('lowercase product mentions still pass through to existing classifier', () => {
      // "littmann" lowercased — guard heuristics need uppercase, so
      // this falls through to the regular classifier which itself
      // returns null (no signal tokens). Same end result, different
      // path. Documents the language-agnostic fallback.
      expect(classifyProductQuery('littman stethoscope')).toBeNull();
      expect(classifyProductQuery('show me some littmann')).toBeNull();
    });
  });
});
