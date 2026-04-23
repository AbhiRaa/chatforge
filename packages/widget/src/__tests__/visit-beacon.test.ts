import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ApiClient } from '../api/client';
import { sessionStore } from '../lib/storage';

describe('ApiClient.recordVisit', () => {
  let originalFetch: typeof globalThis.fetch;
  const fetchMock = vi.fn();

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
    fetchMock.mockReset();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('POSTs to /api/chat/visit with x-api-key and the sessionId', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    const client = new ApiClient('http://api.test', 'pk_test');

    await client.recordVisit('session-abc');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('http://api.test/api/chat/visit');
    expect(init.method).toBe('POST');
    expect(init.headers['x-api-key']).toBe('pk_test');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body)).toEqual({ sessionId: 'session-abc' });
  });

  it('sends an empty-object body when sessionId is omitted', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    const client = new ApiClient('http://api.test', 'pk_test');

    await client.recordVisit();

    const [, init] = fetchMock.mock.calls[0]!;
    expect(JSON.parse(init.body)).toEqual({});
  });

  it('swallows fetch errors silently — never throws to the caller', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    const client = new ApiClient('http://api.test', 'pk_test');

    // The whole point: visit tracking outages must not surface.
    await expect(client.recordVisit('s1')).resolves.toBeUndefined();
  });

  it('never includes brand-identifying strings in URL, headers, or body (Rule 2)', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    const client = new ApiClient('http://api.test', 'pk_test');

    await client.recordVisit('session-abc');

    const [url, init] = fetchMock.mock.calls[0]!;
    const wire = [
      String(url),
      JSON.stringify(init.headers ?? {}),
      String(init.body ?? ''),
    ].join('\n');
    expect(wire.toLowerCase()).not.toContain('chatforge');
  });
});

describe('sessionStore (visit beacon idempotency key)', () => {
  beforeEach(() => {
    try {
      sessionStorage.clear();
    } catch {
      // jsdom may not expose sessionStorage in every worker — tolerate it.
    }
  });

  it('round-trips values under the cf_ prefix', () => {
    sessionStore.set('visited_pk_test', '1');
    expect(sessionStore.get('visited_pk_test')).toBe('1');
    // Verify the prefix is actually applied to the underlying key.
    expect(sessionStorage.getItem('cf_visited_pk_test')).toBe('1');
  });

  it('get returns null for missing keys', () => {
    expect(sessionStore.get('never_set')).toBeNull();
  });

  it('swallows errors when sessionStorage throws (disabled / quota-exceeded)', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get() {
        throw new Error('sessionStorage disabled');
      },
    });

    try {
      // Must not throw. set() returns void; get() returns null.
      expect(() => sessionStore.set('visited_pk_test', '1')).not.toThrow();
      expect(sessionStore.get('visited_pk_test')).toBeNull();
    } finally {
      if (original) {
        Object.defineProperty(globalThis, 'sessionStorage', original);
      }
    }
  });
});
