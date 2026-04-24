/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiClient } from '../api/client';
import { openPersistentStream } from '../api/persistent-stream';

/**
 * Regression guard for Rule 2 (white-label): no `chatforge`-branded string
 * may ever appear on the wire to a tenant's end user. We exercise every new
 * widget→server payload introduced by TODO-220 and assert the request URL,
 * headers, and body (case-insensitive) contain no leak.
 */

describe('TODO-220 Rule 2 wire guards', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('submitFormResponse POSTs no chatforge string in URL, headers, or body', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ messageId: 'receipt-1' }),
    });
    globalThis.fetch = fetchMock;

    const client = new ApiClient('https://api.example.com', 'pk_tenant_key');
    await client.submitFormResponse('prompt-1', 'visitor-1', {
      firstName: 'Ada',
      email: 'ada@acme.local',
      phone: '+919876543210',
    });

    const [url, init] = fetchMock.mock.calls[0]!;
    const wire = [
      String(url),
      JSON.stringify(init.headers ?? {}),
      String(init.body ?? ''),
    ].join('\n');
    expect(wire.toLowerCase()).not.toContain('chatforge');
  });

  it('persistent SSE URL contains no chatforge-branded string', () => {
    // Capture the URL without actually opening a connection. We stub
    // EventSource on globalThis so `new EventSource(url)` just records its
    // argument.
    const urls: string[] = [];
    class StubEventSource {
      constructor(url: string) {
        urls.push(url);
      }
      addEventListener() {}
      close() {}
    }
    (globalThis as unknown as { EventSource: unknown }).EventSource = StubEventSource;

    const handle = openPersistentStream(
      'https://api.example.com',
      'pk_tenant_key',
      'conv-1',
      () => {},
    );
    handle.close();

    expect(urls).toHaveLength(1);
    expect(urls[0]!.toLowerCase()).not.toContain('chatforge');
  });

  it('persistent SSE URL uses ?key= query param auth (EventSource cannot set headers)', () => {
    const urls: string[] = [];
    class StubEventSource {
      constructor(url: string) {
        urls.push(url);
      }
      addEventListener() {}
      close() {}
    }
    (globalThis as unknown as { EventSource: unknown }).EventSource = StubEventSource;

    const handle = openPersistentStream(
      'https://api.example.com',
      'pk_tenant_key',
      'conv-1',
      () => {},
    );
    handle.close();

    expect(urls[0]).toContain('?key=pk_tenant_key');
    expect(urls[0]).toContain('/api/chat/stream/conv-1');
  });
});
