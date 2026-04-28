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
    it.each([
      'show me your most expensive stethoscope',
      'priciest oximeter',
      'highest priced thermometer',
      'top of the line equipment',
      'something premium',
    ])('classifies "%s" as sort_desc', (input) => {
      expect(classifyProductQuery(input)).toMatchObject({
        kind: 'sort_desc',
        sortBy: 'price',
      });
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
});
