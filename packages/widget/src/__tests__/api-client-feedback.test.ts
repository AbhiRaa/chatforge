import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ApiClient } from '../api/client';

describe('ApiClient.submitFeedback', () => {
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

  it('POSTs to /api/chat/messages/:id/feedback with the rating and api key', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    const client = new ApiClient('http://api.test', 'pk_test');

    await client.submitFeedback('msg-1', 1);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('http://api.test/api/chat/messages/msg-1/feedback');
    expect(init.method).toBe('POST');
    expect(init.headers['x-api-key']).toBe('pk_test');
    expect(JSON.parse(init.body)).toEqual({ rating: 1 });
  });

  it('URL-encodes the messageId', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    const client = new ApiClient('http://api.test', 'pk_test');

    await client.submitFeedback('msg/with slashes', -1);

    const [url] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      'http://api.test/api/chat/messages/msg%2Fwith%20slashes/feedback',
    );
  });

  it('throws on a non-OK response so the caller can decide to swallow it', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429 });
    const client = new ApiClient('http://api.test', 'pk_test');

    await expect(client.submitFeedback('msg-1', 1)).rejects.toThrow(
      /Feedback request failed: 429/,
    );
  });
});
