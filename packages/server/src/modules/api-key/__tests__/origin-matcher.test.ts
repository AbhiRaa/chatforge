import { describe, it, expect } from 'vitest';
import { originMatches, isValidOriginPattern } from '../origin-matcher.js';

describe('originMatches', () => {
  it('returns true when patterns list is empty (backward-compat unrestricted)', () => {
    expect(originMatches('https://example.com', [])).toBe(true);
    expect(originMatches(undefined, [])).toBe(true);
  });

  it('returns false when origin is missing and patterns are set', () => {
    expect(originMatches(undefined, ['https://example.com'])).toBe(false);
    expect(originMatches('', ['https://example.com'])).toBe(false);
  });

  describe('exact match', () => {
    it('matches identical origin', () => {
      expect(originMatches('https://example.com', ['https://example.com'])).toBe(true);
    });

    it('does NOT match when origin has trailing slash', () => {
      // Origin headers do NOT include a trailing slash. Pattern is stored
      // exactly as configured; with a trailing slash they won't equal.
      expect(originMatches('https://example.com/', ['https://example.com'])).toBe(false);
    });

    it('rejects when scheme differs', () => {
      expect(originMatches('http://example.com', ['https://example.com'])).toBe(false);
    });

    it('treats explicit port as part of the origin', () => {
      expect(
        originMatches('https://example.com:3000', ['https://example.com:3000']),
      ).toBe(true);
    });

    it('does not treat :443 and default port as equivalent', () => {
      // Be explicit: ports are compared literally either way.
      expect(originMatches('https://example.com:443', ['https://example.com'])).toBe(false);
      expect(originMatches('https://example.com', ['https://example.com:443'])).toBe(false);
    });

    it('matches against any pattern in the list', () => {
      expect(
        originMatches('https://two.com', ['https://one.com', 'https://two.com']),
      ).toBe(true);
    });
  });

  describe('wildcard subdomain', () => {
    it('matches a single-level subdomain', () => {
      expect(
        originMatches('https://sub.example.com', ['https://*.example.com']),
      ).toBe(true);
    });

    it('does NOT match the bare apex domain', () => {
      // `*.example.com` requires a subdomain component; otherwise the wildcard
      // degenerates into an empty prefix.
      expect(originMatches('https://example.com', ['https://*.example.com'])).toBe(false);
    });

    it('blocks the suffix-match trap (critical security test)', () => {
      // `evilexample.com` ends with `example.com` but is NOT a subdomain.
      // A naive `.endsWith('example.com')` check would incorrectly match.
      expect(
        originMatches('https://evilexample.com', ['https://*.example.com']),
      ).toBe(false);
    });

    it('matches multi-level subdomains', () => {
      expect(
        originMatches('https://a.b.example.com', ['https://*.example.com']),
      ).toBe(true);
      expect(
        originMatches('https://deep.sub.sub.example.com', ['https://*.example.com']),
      ).toBe(true);
    });

    it('requires the wildcard scheme to match the origin scheme', () => {
      expect(originMatches('http://sub.example.com', ['https://*.example.com'])).toBe(false);
    });

    it('wildcard + exact list matches either form', () => {
      const patterns = ['https://example.com', 'https://*.example.com'];
      expect(originMatches('https://example.com', patterns)).toBe(true);
      expect(originMatches('https://sub.example.com', patterns)).toBe(true);
      expect(originMatches('https://evilexample.com', patterns)).toBe(false);
    });
  });
});

describe('isValidOriginPattern', () => {
  it('accepts https exact origins', () => {
    expect(isValidOriginPattern('https://example.com')).toBe(true);
    expect(isValidOriginPattern('https://app.example.com')).toBe(true);
  });

  it('accepts http exact origins (http allowed for local dev)', () => {
    expect(isValidOriginPattern('http://example.com')).toBe(true);
  });

  it('accepts origins with explicit ports', () => {
    expect(isValidOriginPattern('https://example.com:3000')).toBe(true);
    expect(isValidOriginPattern('http://example.com:8080')).toBe(true);
  });

  it('accepts wildcard subdomain patterns', () => {
    expect(isValidOriginPattern('https://*.example.com')).toBe(true);
    expect(isValidOriginPattern('https://*.app.example.com')).toBe(true);
  });

  it('rejects trailing slash', () => {
    expect(isValidOriginPattern('https://example.com/')).toBe(false);
  });

  it('rejects paths and query strings', () => {
    expect(isValidOriginPattern('https://example.com/widget')).toBe(false);
    expect(isValidOriginPattern('https://example.com?q=1')).toBe(false);
  });

  it('rejects non-http(s) schemes', () => {
    expect(isValidOriginPattern('ftp://example.com')).toBe(false);
    expect(isValidOriginPattern('file://example.com')).toBe(false);
  });

  it('rejects missing scheme', () => {
    expect(isValidOriginPattern('example.com')).toBe(false);
  });

  it('rejects overly-broad wildcards (must have a dot in the suffix)', () => {
    // `https://*.com` would match any `.com` domain — disallow.
    expect(isValidOriginPattern('https://*.com')).toBe(false);
  });

  it('rejects wildcards that are not subdomain prefixes', () => {
    expect(isValidOriginPattern('https://example.*.com')).toBe(false);
    expect(isValidOriginPattern('https://*example.com')).toBe(false);
  });

  it('rejects invalid port numbers', () => {
    expect(isValidOriginPattern('https://example.com:0')).toBe(false);
    expect(isValidOriginPattern('https://example.com:99999')).toBe(false);
  });

  it('rejects bare hostnames without a port (too loose)', () => {
    expect(isValidOriginPattern('https://localhost')).toBe(false);
  });

  it('accepts bare hostnames WITH an explicit port (covers local dev)', () => {
    expect(isValidOriginPattern('http://localhost:5173')).toBe(true);
    expect(isValidOriginPattern('http://localhost:3000')).toBe(true);
  });

  it('rejects empty strings and whitespace', () => {
    expect(isValidOriginPattern('')).toBe(false);
    expect(isValidOriginPattern('  https://example.com')).toBe(false);
    expect(isValidOriginPattern('https://example.com ')).toBe(false);
  });
});
