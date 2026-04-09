import type { TenantWidgetConfig, SSEChunk } from '../types';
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

  async sendMessage(
    message: string,
    visitorId: string,
    sessionId: string,
    onChunk: (chunk: SSEChunk) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const res = await fetch(`${this.baseUrl}/api/chat/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
      },
      body: JSON.stringify({ message, visitorId, sessionId }),
      signal,
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Chat request failed: ${res.status} ${text}`);
    }

    await readSSEStream(res, onChunk, signal);
  }
}
