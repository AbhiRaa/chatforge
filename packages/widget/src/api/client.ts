import type {
  TenantWidgetConfig,
  SSEChunk,
  HistoryResponse,
  CustomerData,
  FeedbackRating,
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
