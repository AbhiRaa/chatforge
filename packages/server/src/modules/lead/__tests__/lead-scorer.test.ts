import { describe, it, expect } from 'vitest';
import { computeScore, getTenantScoringWeights, type ScoreInput } from '../lead-scorer.js';

function baseInput(overrides: Partial<ScoreInput> = {}): ScoreInput {
  return {
    email: null,
    phone: null,
    name: null,
    organization: null,
    wcCustomer: false,
    bulkInquiry: false,
    quantity: null,
    oosWithContact: false,
    productInterestCount: 0,
    handoffRequested: false,
    exitIntentWithContact: false,
    llmConfidence: 'high',
    staleAgeDays: 0,
    ...overrides,
  };
}

describe('computeScore', () => {
  describe('additive components', () => {
    it('email adds 15', () => {
      const out = computeScore(baseInput({ email: 'a@b.com' }));
      expect(out.breakdown.email).toBe(15);
      expect(out.score).toBe(15);
    });

    it('phone adds 20', () => {
      expect(computeScore(baseInput({ phone: '+919000000000' })).score).toBe(20);
    });

    it('name adds 5', () => {
      expect(computeScore(baseInput({ name: 'Jane' })).score).toBe(5);
    });

    it('organization adds 20', () => {
      expect(computeScore(baseInput({ organization: 'Acme Hospital' })).score).toBe(20);
    });

    it('wcCustomer adds 25', () => {
      expect(computeScore(baseInput({ wcCustomer: true })).score).toBe(25);
    });

    it('bulkInquiry adds 15', () => {
      expect(computeScore(baseInput({ bulkInquiry: true })).score).toBe(15);
    });

    it('quantity>=10 adds 10, <10 adds 0', () => {
      expect(computeScore(baseInput({ quantity: 10 })).score).toBe(10);
      expect(computeScore(baseInput({ quantity: 9 })).score).toBe(0);
    });

    it('oosWithContact adds 20', () => {
      expect(computeScore(baseInput({ oosWithContact: true })).score).toBe(20);
    });

    it('productInterest adds 5/each capped at 15', () => {
      expect(computeScore(baseInput({ productInterestCount: 1 })).score).toBe(5);
      expect(computeScore(baseInput({ productInterestCount: 2 })).score).toBe(10);
      expect(computeScore(baseInput({ productInterestCount: 3 })).score).toBe(15);
      expect(computeScore(baseInput({ productInterestCount: 10 })).score).toBe(15);
    });

    it('handoffRequested adds 20', () => {
      expect(computeScore(baseInput({ handoffRequested: true })).score).toBe(20);
    });

    it('exitIntentWithContact adds 5', () => {
      expect(computeScore(baseInput({ exitIntentWithContact: true })).score).toBe(5);
    });
  });

  describe('multipliers', () => {
    it('low confidence applies 0.85×', () => {
      const out = computeScore(
        baseInput({ email: 'a@b.com', phone: '+919', llmConfidence: 'low' }),
      );
      expect(out.breakdown.subtotal).toBe(35);
      expect(out.breakdown.lowConfidenceMultiplier).toBe(0.85);
      expect(out.score).toBe(Math.round(35 * 0.85));
    });

    it('stale age >30 days applies 0.5×', () => {
      const out = computeScore(
        baseInput({ email: 'a@b.com', phone: '+919', staleAgeDays: 45 }),
      );
      expect(out.breakdown.staleAgeMultiplier).toBe(0.5);
      expect(out.score).toBe(Math.round(35 * 0.5));
    });

    it('both multipliers compound', () => {
      const out = computeScore(
        baseInput({ email: 'a@b.com', phone: '+919', llmConfidence: 'low', staleAgeDays: 45 }),
      );
      expect(out.score).toBe(Math.round(35 * 0.85 * 0.5));
    });
  });

  describe('priority ladder', () => {
    it('<20 → low', () => {
      expect(computeScore(baseInput({ name: 'X' })).priority).toBe('low');
    });
    it('20-39 → normal (at 39)', () => {
      const out = computeScore(
        baseInput({ phone: '+91', productInterestCount: 3, name: 'x' }),
      );
      expect(out.score).toBe(40);
      expect(out.priority).toBe('normal');
    });
    it('20-49 → normal', () => {
      // phone+oos+productInterest(1) = 20+20+5 = 45 — the 5870 case
      const out = computeScore(
        baseInput({ phone: '+919013788696', oosWithContact: true, productInterestCount: 1 }),
      );
      expect(out.score).toBe(45);
      expect(out.priority).toBe('normal');
      expect(out.type).toBe('contact');
    });
    it('50-69 → high (engaged + contactable)', () => {
      // email+phone+productInterest(3) = 15+20+15 = 50
      const out = computeScore(
        baseInput({ email: 'a@b.com', phone: '+91', productInterestCount: 3 }),
      );
      expect(out.score).toBe(50);
      expect(out.priority).toBe('high');
    });
    it('70+ → urgent (multi-signal hot individual lead)', () => {
      // full contact + handoff + product interest = 15+20+5+20+15 = 75
      const out = computeScore(
        baseInput({
          email: 'a@b.com',
          phone: '+91',
          name: 'Dr X',
          handoffRequested: true,
          productInterestCount: 3,
        }),
      );
      expect(out.score).toBe(75);
      expect(out.priority).toBe('urgent');
    });
    it('70+ → urgent (B2B + customer)', () => {
      const out = computeScore(
        baseInput({
          email: 'a@b.com',
          phone: '+91',
          organization: 'Acme',
          wcCustomer: true,
          bulkInquiry: true,
        }),
      );
      expect(out.score).toBeGreaterThanOrEqual(70);
      expect(out.priority).toBe('urgent');
    });
  });

  describe('type derivation', () => {
    it('wcCustomer always → customer', () => {
      expect(computeScore(baseInput({ wcCustomer: true })).type).toBe('customer');
    });
    it('organization → b2b', () => {
      expect(computeScore(baseInput({ organization: 'Acme' })).type).toBe('b2b');
    });
    it('bulkInquiry → b2b even without org', () => {
      expect(computeScore(baseInput({ bulkInquiry: true })).type).toBe('b2b');
    });
    it('score>=40 without b2b signal → contact', () => {
      const out = computeScore(
        baseInput({ phone: '+91', oosWithContact: true, productInterestCount: 1 }),
      );
      expect(out.type).toBe('contact');
    });
    it('low score no b2b signal → warm', () => {
      expect(computeScore(baseInput({ name: 'x' })).type).toBe('warm');
    });
  });

  describe('the 5870 regression case', () => {
    it('phone + oos + 1 product interest scores 45 → contact/normal', () => {
      const out = computeScore(
        baseInput({
          phone: '+919013788696',
          oosWithContact: true,
          productInterestCount: 1,
        }),
      );
      expect(out.score).toBe(45);
      expect(out.type).toBe('contact');
      expect(out.priority).toBe('normal');
    });
  });

  describe('breakdown shape', () => {
    it('records each component and subtotal/final', () => {
      const out = computeScore(
        baseInput({ email: 'a@b.com', phone: '+91', llmConfidence: 'low' }),
      );
      expect(out.breakdown.email).toBe(15);
      expect(out.breakdown.phone).toBe(20);
      expect(out.breakdown.subtotal).toBe(35);
      expect(out.breakdown.lowConfidenceMultiplier).toBe(0.85);
      expect(out.breakdown.final).toBe(out.score);
    });
  });

  describe('per-tenant weight overrides', () => {
    it('halves email weight via weights override', () => {
      const out = computeScore(baseInput({ email: 'a@b.com' }), { email: 7 });
      expect(out.breakdown.email).toBe(7);
      expect(out.score).toBe(7);
    });

    it('zeroed-out phone weight produces zero contribution', () => {
      const out = computeScore(baseInput({ phone: '+919876543210' }), { phone: 0 });
      expect(out.breakdown.phone).toBe(0);
      expect(out.score).toBe(0);
    });

    it('partial overrides preserve default weights for unspecified fields', () => {
      // email override only; phone still uses default 20.
      const out = computeScore(baseInput({ email: 'a@b.com', phone: '+91' }), { email: 50 });
      expect(out.score).toBe(50 + 20);
    });

    it('product interest cap honors override', () => {
      const out = computeScore(baseInput({ productInterestCount: 10 }), {
        productInterestEach: 10,
        productInterestCap: 50,
      });
      expect(out.breakdown.productInterest).toBe(50);
    });
  });
});

describe('getTenantScoringWeights', () => {
  it('extracts valid numeric weights', () => {
    const w = getTenantScoringWeights({
      scoringWeights: { email: 30, phone: 10, name: 2 },
    });
    expect(w).toEqual({ email: 30, phone: 10, name: 2 });
  });

  it('drops unknown keys', () => {
    const w = getTenantScoringWeights({
      scoringWeights: { email: 30, bogusField: 100, phone: 10 },
    });
    expect(w).toEqual({ email: 30, phone: 10 });
  });

  it('rejects non-numeric and negative values', () => {
    const w = getTenantScoringWeights({
      scoringWeights: { email: '30', phone: -5, name: 3 },
    });
    expect(w).toEqual({ name: 3 });
  });

  it('returns undefined for no override', () => {
    expect(getTenantScoringWeights(null)).toBeUndefined();
    expect(getTenantScoringWeights(undefined)).toBeUndefined();
    expect(getTenantScoringWeights({})).toBeUndefined();
    expect(getTenantScoringWeights({ scoringWeights: null })).toBeUndefined();
    expect(getTenantScoringWeights({ scoringWeights: {} })).toBeUndefined();
    expect(getTenantScoringWeights({ scoringWeights: { bogus: 5 } })).toBeUndefined();
  });

  it('accepts zero as a valid weight', () => {
    expect(getTenantScoringWeights({ scoringWeights: { phone: 0 } })).toEqual({ phone: 0 });
  });
});
