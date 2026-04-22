import pino from 'pino';

import type { EmailProvider, SendEmailInput, SendEmailResult } from './email-provider.js';

const logger = pino({ name: 'brevo-email-provider' });

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const DEFAULT_TIMEOUT_MS = 10_000;

export class BrevoApiError extends Error {
  readonly status: number;
  readonly responseBody: string;

  constructor(status: number, responseBody: string, message: string) {
    super(message);
    this.name = 'BrevoApiError';
    this.status = status;
    this.responseBody = responseBody;
  }
}

export interface BrevoEmailProviderOptions {
  apiKey: string;
  /** Override the Brevo API endpoint (used by tests). */
  endpoint?: string;
  /** Per-send timeout in ms. Defaults to 10s. */
  timeoutMs?: number;
  /** Injectable fetch (defaults to global `fetch`) for testing. */
  fetchImpl?: typeof fetch;
}

/**
 * BrevoEmailProvider — POSTs to Brevo's transactional email API.
 *
 * Single synchronous call per send. On failure, throws {@link BrevoApiError}
 * with the HTTP status and response body so callers can decide whether to
 * surface or swallow. No retry/backoff here — email volume is low for now;
 * a queue lands in a later TODO if volume grows.
 */
export class BrevoEmailProvider implements EmailProvider {
  readonly name = 'brevo' as const;

  private readonly apiKey: string;
  private readonly endpoint: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: BrevoEmailProviderOptions) {
    if (!opts.apiKey) {
      throw new Error('BrevoEmailProvider requires a non-empty apiKey');
    }
    this.apiKey = opts.apiKey;
    this.endpoint = opts.endpoint ?? BREVO_ENDPOINT;
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  async send(input: SendEmailInput): Promise<SendEmailResult> {
    const payload = {
      sender: { email: input.from.email, name: input.from.name },
      to: [{ email: input.to.email, ...(input.to.name ? { name: input.to.name } : {}) }],
      ...(input.replyTo
        ? {
            replyTo: {
              email: input.replyTo.email,
              ...(input.replyTo.name ? { name: input.replyTo.name } : {}),
            },
          }
        : {}),
      subject: input.subject,
      htmlContent: input.html,
      textContent: input.text,
      ...(input.tags && input.tags.length > 0 ? { tags: input.tags } : {}),
      ...(input.headers && Object.keys(input.headers).length > 0 ? { headers: input.headers } : {}),
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: {
          'api-key': this.apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw new BrevoApiError(
          0,
          '',
          `Brevo request timed out after ${this.timeoutMs}ms`,
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }

    const bodyText = await response.text();

    if (response.status === 201 || response.status === 200) {
      const parsed = safeParseJson(bodyText);
      const messageId =
        (parsed && typeof parsed === 'object' && 'messageId' in parsed
          ? String((parsed as Record<string, unknown>)['messageId'])
          : null) ?? `brevo-${Date.now()}`;
      return { messageId, provider: this.name };
    }

    // Log with a redacted payload so ops can diagnose without leaking bodies
    // into every log shipper. The full responseBody rides on the thrown error.
    logger.warn(
      {
        status: response.status,
        to: input.to.email,
        subject: input.subject,
      },
      'brevo.send.failed',
    );

    const message = `Brevo send failed: HTTP ${response.status}`;
    throw new BrevoApiError(response.status, bodyText, message);
  }
}

function safeParseJson(raw: string): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
