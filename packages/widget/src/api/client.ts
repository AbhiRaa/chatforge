import type {
  TenantWidgetConfig,
  SSEChunk,
  HistoryResponse,
  CustomerData,
  FeedbackRating,
  ContactFormValues,
  ContactFormSubmitResult,
  ContactFormSubmitError,
  ContactFormField,
} from '../types';
import { readSSEStream } from './sse-parser';

export class ApiClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(apiUrl: string, apiKey: string) {
    this.baseUrl = apiUrl.replace(/\/$/, '');
    this.apiKey = apiKey;
  }

  async fetchConfig(): Promise<TenantWidgetConfig> {
    const res = await fetch(
      `${this.baseUrl}/api/widget/config?key=${encodeURIComponent(this.apiKey)}`,
    );
    if (!res.ok) throw new Error(`Failed to fetch widget config: ${res.status}`);
    return res.json() as Promise<TenantWidgetConfig>;
  }

  async fetchHistory(visitorId: string, sessionId?: string): Promise<HistoryResponse> {
    const params = new URLSearchParams({ visitorId });
    if (sessionId) {
      params.set('sessionId', sessionId);
    }

    const res = await fetch(`${this.baseUrl}/api/chat/history?${params.toString()}`, {
      headers: { 'x-api-key': this.apiKey },
    });

    if (!res.ok) {
      throw new Error(`Failed to fetch history: ${res.status}`);
    }

    return res.json() as Promise<HistoryResponse>;
  }

  async sendMessage(
    message: string,
    visitorId: string,
    sessionId: string,
    onChunk: (chunk: SSEChunk) => void,
    signal?: AbortSignal,
    customerData?: CustomerData,
  ): Promise<void> {
    const body: Record<string, unknown> = { message, visitorId, sessionId };
    if (customerData) {
      body.customerData = customerData;
    }

    const res = await fetch(`${this.baseUrl}/api/chat/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
      },
      body: JSON.stringify(body),
      signal,
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Chat request failed: ${res.status} ${text}`);
    }

    await readSSEStream(res, onChunk, signal);
  }

  /**
   * Fire-and-forget visit beacon. Feeds the Visited stage at the top of the
   * conversion funnel. Callers wrap this in a session-idempotency check —
   * the client itself makes no attempt to deduplicate.
   *
   * Must never throw to the caller on a network failure; visit tracking
   * outages are invisible to the end user by design.
   */
  async recordVisit(sessionId?: string): Promise<void> {
    try {
      const body = sessionId ? JSON.stringify({ sessionId }) : '{}';
      await fetch(`${this.baseUrl}/api/chat/visit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
        },
        body,
      });
    } catch {
      // swallow — visit tracking never breaks the widget
    }
  }

  /**
   * Submits a contact-form response to the server. Returns a discriminated
   * result so the caller can branch on `ok` without throwing on validation
   * failures — network/500s still throw so the widget can surface a generic
   * error. Field-level 400 errors round-trip via `fieldErrors` for inline
   * rendering.
   */
  async submitFormResponse(
    messageId: string,
    visitorId: string,
    values: ContactFormValues,
  ): Promise<ContactFormSubmitResult | ContactFormSubmitError> {
    const res = await fetch(
      `${this.baseUrl}/api/chat/messages/${encodeURIComponent(messageId)}/form-response`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
        },
        body: JSON.stringify({ visitorId, values }),
      },
    );

    if (res.ok) {
      const body = (await res.json()) as { messageId?: string; alreadySubmitted?: boolean };
      const result: ContactFormSubmitResult = { ok: true };
      if (body.messageId) result.messageId = body.messageId;
      if (body.alreadySubmitted) result.alreadySubmitted = body.alreadySubmitted;
      return result;
    }

    if (res.status === 400) {
      const body = (await res.json().catch(() => ({}))) as {
        fieldErrors?: Partial<Record<ContactFormField, string>>;
        error?: string;
      };
      return {
        ok: false,
        fieldErrors: body.fieldErrors,
        message: body.error,
      };
    }

    throw new Error(`Form submission failed: ${res.status}`);
  }

  /**
   * Posts a thumbs up/down rating for an assistant message. Best-effort: the
   * caller is expected to swallow errors silently so a broken feedback call
   * never surfaces to the end user.
   */
  async submitFeedback(messageId: string, rating: FeedbackRating): Promise<void> {
    const res = await fetch(
      `${this.baseUrl}/api/chat/messages/${encodeURIComponent(messageId)}/feedback`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
        },
        body: JSON.stringify({ rating }),
      },
    );

    if (!res.ok) {
      throw new Error(`Feedback request failed: ${res.status}`);
    }
  }
}
