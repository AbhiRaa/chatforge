import { describe, it, expect, vi } from 'vitest';

import {
  BrevoApiError,
  BrevoEmailProvider,
} from '../providers/brevo-email-provider.js';
import type { SendEmailInput } from '../providers/email-provider.js';

const baseInput: SendEmailInput = {
  to: { email: 'owner@acme.local', name: 'Acme Owner' },
  from: { email: 'noreply@chatforge.dev', name: 'ChatForge' },
  replyTo: { email: 'support@acme.local' },
  subject: 'Reset your password',
  html: '<p>Click <a href="https://x">here</a></p>',
  text: 'Click https://x',
  tags: ['password-reset'],
  headers: { 'List-Unsubscribe': '<mailto:unsub@acme.local>' },
};

function buildFetchMock(status: number, body: string = JSON.stringify({ messageId: 'brevo-id-1' })) {
  return vi.fn(async () => new Response(body, { status }));
}

describe('BrevoEmailProvider', () => {
  it('rejects empty API keys at construction', () => {
    expect(() => new BrevoEmailProvider({ apiKey: '' })).toThrow(/apiKey/);
  });

  it('POSTs the correct payload shape and returns messageId on 201', async () => {
    const fetchImpl = buildFetchMock(201) as unknown as typeof fetch;
    const provider = new BrevoEmailProvider({ apiKey: 'test-key', fetchImpl });

    const result = await provider.send(baseInput);

    expect(result.provider).toBe('brevo');
    expect(result.messageId).toBe('brevo-id-1');

    const fetchMock = fetchImpl as unknown as ReturnType<typeof vi.fn>;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect((init as RequestInit).method).toBe('POST');
    const headers = (init as RequestInit).headers as Record<string, string>;
    expect(headers['api-key']).toBe('test-key');
    expect(headers['Content-Type']).toBe('application/json');

    const body = JSON.parse((init as RequestInit).body as string) as Record<string, unknown>;
    expect(body['sender']).toEqual({ email: 'noreply@chatforge.dev', name: 'ChatForge' });
    expect(body['to']).toEqual([{ email: 'owner@acme.local', name: 'Acme Owner' }]);
    expect(body['replyTo']).toEqual({ email: 'support@acme.local' });
    expect(body['subject']).toBe('Reset your password');
    expect(body['htmlContent']).toBe(baseInput.html);
    expect(body['textContent']).toBe(baseInput.text);
    expect(body['tags']).toEqual(['password-reset']);
    expect(body['headers']).toEqual({ 'List-Unsubscribe': '<mailto:unsub@acme.local>' });
  });

  it('treats HTTP 200 as success', async () => {
    const fetchImpl = buildFetchMock(200) as unknown as typeof fetch;
    const provider = new BrevoEmailProvider({ apiKey: 'k', fetchImpl });
    const result = await provider.send(baseInput);
    expect(result.messageId).toBe('brevo-id-1');
  });

  it('throws BrevoApiError with status + body on 4xx', async () => {
    const fetchImpl = buildFetchMock(
      400,
      JSON.stringify({ code: 'invalid_parameter', message: 'bad sender' }),
    ) as unknown as typeof fetch;
    const provider = new BrevoEmailProvider({ apiKey: 'k', fetchImpl });

    await expect(provider.send(baseInput)).rejects.toMatchObject({
      name: 'BrevoApiError',
      status: 400,
      responseBody: expect.stringContaining('invalid_parameter'),
    });
  });

  it('throws BrevoApiError on 429 rate limit', async () => {
    const fetchImpl = buildFetchMock(
      429,
      JSON.stringify({ code: 'too_many_requests', message: 'slow down' }),
    ) as unknown as typeof fetch;
    const provider = new BrevoEmailProvider({ apiKey: 'k', fetchImpl });

    const err = await provider.send(baseInput).catch((e: unknown) => e as BrevoApiError);
    expect(err).toBeInstanceOf(BrevoApiError);
    expect((err as BrevoApiError).status).toBe(429);
  });

  it('throws BrevoApiError on 5xx', async () => {
    const fetchImpl = buildFetchMock(500, 'upstream crash') as unknown as typeof fetch;
    const provider = new BrevoEmailProvider({ apiKey: 'k', fetchImpl });

    const err = await provider.send(baseInput).catch((e: unknown) => e as BrevoApiError);
    expect((err as BrevoApiError).status).toBe(500);
    expect((err as BrevoApiError).responseBody).toBe('upstream crash');
  });

  it('maps AbortError to a timeout BrevoApiError', async () => {
    const fetchImpl = vi.fn(async (_url: unknown, init: unknown) => {
      // Wait for abort
      await new Promise<void>((_resolve, reject) => {
        const signal = (init as RequestInit).signal as AbortSignal | null;
        signal?.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
      return new Response('', { status: 200 });
    }) as unknown as typeof fetch;

    const provider = new BrevoEmailProvider({
      apiKey: 'k',
      fetchImpl,
      timeoutMs: 5,
    });

    const err = await provider.send(baseInput).catch((e: unknown) => e as BrevoApiError);
    expect(err).toBeInstanceOf(BrevoApiError);
    expect((err as BrevoApiError).message).toContain('timed out');
  });

  it('omits optional fields when unset', async () => {
    const fetchImpl = buildFetchMock(201) as unknown as typeof fetch;
    const provider = new BrevoEmailProvider({ apiKey: 'k', fetchImpl });

    await provider.send({
      to: { email: 'minimal@x.local' },
      from: { email: 'n@y.local', name: 'N' },
      subject: 's',
      html: '<p/>',
      text: 't',
    });

    const fetchMock = fetchImpl as unknown as ReturnType<typeof vi.fn>;
    const body = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string) as Record<string, unknown>;
    expect(body['to']).toEqual([{ email: 'minimal@x.local' }]);
    expect(body['replyTo']).toBeUndefined();
    expect(body['tags']).toBeUndefined();
    expect(body['headers']).toBeUndefined();
  });

  it('falls back to synthetic messageId when response body omits it', async () => {
    const fetchImpl = buildFetchMock(201, JSON.stringify({})) as unknown as typeof fetch;
    const provider = new BrevoEmailProvider({ apiKey: 'k', fetchImpl });
    const result = await provider.send(baseInput);
    expect(result.messageId).toMatch(/^brevo-\d+$/);
  });
});
