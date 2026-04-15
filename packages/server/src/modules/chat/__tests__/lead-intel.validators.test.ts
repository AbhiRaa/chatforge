import { describe, it, expect, vi } from 'vitest';

// lead-intel.validators.ts transitively imports chat.service.ts, which calls
// parseEnv() at module load. Stub the env module so this pure-fn test suite
// doesn't need DATABASE_URL/JWT_SECRET in process.env.
vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    LLM_PROVIDER: 'openai' as const,
    OPENAI_API_KEY: 'test-key',
    ANTHROPIC_API_KEY: undefined,
    EMBEDDING_PROVIDER: 'openai' as const,
    EMBEDDING_MODEL: 'text-embedding-3-small',
    CONVERSATION_INACTIVITY_MS: 30 * 60 * 1000,
  }),
}));

import {
  DEFAULT_COUNTRY_CODE,
  DEFAULT_COUNTRY_CODE_BY_TENANT,
  toE164,
  validateEmail,
  validatePhone,
} from '../lead-intel.validators.js';

describe('toE164', () => {
  describe('+91 (default, Indian mobile)', () => {
    const cases: Array<[string, string | null]> = [
      ['9876543210', '+919876543210'],
      ['+91 98765 43210', '+919876543210'],
      ['91-9876543210', '+919876543210'],
      ['098765 43210', '+919876543210'],
      ['(98765) 43210', '+919876543210'],
      ['+919876543210', '+919876543210'],
      ['1234567890', null], // starts with 1 (Indian mobile must start [6-9])
      ['191919191919', null], // 12 digits
      ['98765', null], // too short
      ['', null],
      ['abc def', null],
    ];
    it.each(cases)('toE164(%s) → %s', (input, expected) => {
      expect(toE164(input, '+91')).toBe(expected);
    });

    it('defaults to +91 when countryCode arg omitted', () => {
      expect(toE164('9876543210')).toBe('+919876543210');
    });
  });

  describe('+1 (US/CA NANP)', () => {
    const cases: Array<[string, string | null]> = [
      ['2125551234', '+12125551234'],
      ['+1 212-555-1234', '+12125551234'],
      ['(212) 555-1234', '+12125551234'],
      ['1-212-555-1234', '+12125551234'],
      ['1125551234', null], // area code cannot start with 1
      ['0125551234', null], // area code cannot start with 0 (leading 0 stripped, still invalid)
      ['212555', null], // too short
    ];
    it.each(cases)('toE164(%s, "+1") → %s', (input, expected) => {
      expect(toE164(input, '+1')).toBe(expected);
    });
  });

  describe('+44 (UK)', () => {
    const cases: Array<[string, string | null]> = [
      ['7700900123', '+447700900123'], // 10-digit national
      ['+44 7700 900123', '+447700900123'],
      ['07700900123', '+447700900123'], // leading trunk 0
      ['123456789', '+44123456789'], // 9 digits allowed
      ['0', null], // too short
    ];
    it.each(cases)('toE164(%s, "+44") → %s', (input, expected) => {
      expect(toE164(input, '+44')).toBe(expected);
    });
  });

  describe('unknown prefix fallback (generic E.164)', () => {
    it('accepts 7-15 national digits starting 1-9', () => {
      expect(toE164('1234567', '+49')).toBe('+491234567'); // 7 digits min
      expect(toE164('123456789012345', '+49')).toBe('+49123456789012345'); // 15 digits max
    });
    it('rejects shorter/longer/leading-0 national numbers', () => {
      expect(toE164('123456', '+49')).toBeNull(); // 6 digits
      expect(toE164('0123456', '+49')).toBeNull(); // leading 0 collapses → 123456 still 6 digits
      expect(toE164('1234567890123456', '+49')).toBeNull(); // 16 digits
    });
    it('strips whitespace/parens/dashes', () => {
      expect(toE164('(012) 345-6789', '+49')).toBe('+49123456789'); // leading 0 consumed
    });
  });

  describe('edge cases', () => {
    it('returns null for null/undefined/empty', () => {
      expect(toE164(null)).toBeNull();
      expect(toE164(undefined)).toBeNull();
      expect(toE164('')).toBeNull();
    });
    it('rejects malformed countryCode', () => {
      expect(toE164('9876543210', 'invalid')).toBeNull();
      expect(toE164('9876543210', '91')).toBeNull();
      expect(toE164('9876543210', '+')).toBeNull();
    });
  });
});

describe('validatePhone', () => {
  it('defaults to +91', () => {
    expect(validatePhone('9876543210')).toBe('+919876543210');
  });
  it('accepts explicit country code', () => {
    expect(validatePhone('2125551234', '+1')).toBe('+12125551234');
  });
  it('rejects null', () => {
    expect(validatePhone(null)).toBeNull();
  });
});

describe('DEFAULT_COUNTRY_CODE_BY_TENANT', () => {
  it('returns tenant-configured code when valid', () => {
    expect(DEFAULT_COUNTRY_CODE_BY_TENANT({ defaultCountryCode: '+1' })).toBe('+1');
    expect(DEFAULT_COUNTRY_CODE_BY_TENANT({ defaultCountryCode: '+44' })).toBe('+44');
    expect(DEFAULT_COUNTRY_CODE_BY_TENANT({ defaultCountryCode: '+91' })).toBe('+91');
  });
  it('falls back to +91 when missing/malformed', () => {
    expect(DEFAULT_COUNTRY_CODE_BY_TENANT(null)).toBe(DEFAULT_COUNTRY_CODE);
    expect(DEFAULT_COUNTRY_CODE_BY_TENANT(undefined)).toBe(DEFAULT_COUNTRY_CODE);
    expect(DEFAULT_COUNTRY_CODE_BY_TENANT({})).toBe(DEFAULT_COUNTRY_CODE);
    expect(DEFAULT_COUNTRY_CODE_BY_TENANT({ defaultCountryCode: '91' })).toBe(DEFAULT_COUNTRY_CODE);
    expect(DEFAULT_COUNTRY_CODE_BY_TENANT({ defaultCountryCode: 91 })).toBe(DEFAULT_COUNTRY_CODE);
    expect(DEFAULT_COUNTRY_CODE_BY_TENANT('+1')).toBe(DEFAULT_COUNTRY_CODE);
  });
});

describe('validateEmail (smoke)', () => {
  it('normalizes casing', () => {
    expect(validateEmail('USER@Example.COM')).toBe('user@example.com');
  });
  it('rejects malformed', () => {
    expect(validateEmail('not-an-email')).toBeNull();
  });
});
