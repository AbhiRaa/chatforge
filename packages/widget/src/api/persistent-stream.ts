import type { ContactFormPayload, HumanReplyMetadata } from '../types';

/**
 * Decoded frame from the persistent SSE channel. The widget only cares about
 * four event types — everything else is ignored (forward-compat).
 */
export type PersistentStreamEvent =
  | { type: 'message'; id: string; role: string; content: string; metadata: Record<string, unknown>; createdAt: string }
  | { type: 'agent-takeover'; agentTakenOverAt: string }
  | { type: 'closed'; endedAt: string; reason?: string }
  | { type: 'ping'; t: number };

export interface PersistentStreamHandle {
  /** Close the EventSource and stop reconnect attempts. */
  close(): void;
}

/**
 * Opens the persistent SSE channel (GET /api/chat/stream/:conversationId).
 * Uses the browser's native `EventSource` so Last-Event-ID replay works on
 * automatic reconnects — the widget doesn't need to track reconnect state
 * itself. Auth flows via `?key=` query param since EventSource cannot set
 * headers in browsers.
 *
 * The `onEvent` callback is invoked per decoded frame. Unknown event types
 * are dropped silently so the server can extend the taxonomy without a
 * widget redeploy.
 */
export function openPersistentStream(
  baseUrl: string,
  apiKey: string,
  conversationId: string,
  onEvent: (event: PersistentStreamEvent) => void,
): PersistentStreamHandle {
  const url = `${baseUrl.replace(/\/$/, '')}/api/chat/stream/${encodeURIComponent(
    conversationId,
  )}?key=${encodeURIComponent(apiKey)}`;

  const source = new EventSource(url);

  source.addEventListener('message', (ev) => {
    try {
      const data = JSON.parse((ev as MessageEvent).data);
      onEvent({
        type: 'message',
        id: String(data.id ?? ''),
        role: String(data.role ?? ''),
        content: String(data.content ?? ''),
        metadata: (data.metadata ?? {}) as Record<string, unknown>,
        createdAt: String(data.createdAt ?? new Date().toISOString()),
      });
    } catch {
      // Ignore malformed frames; the next reconnect will resync via
      // Last-Event-ID.
    }
  });

  source.addEventListener('agent-takeover', (ev) => {
    try {
      const data = JSON.parse((ev as MessageEvent).data);
      onEvent({
        type: 'agent-takeover',
        agentTakenOverAt: String(data.agentTakenOverAt ?? ''),
      });
    } catch {
      // ignore
    }
  });

  source.addEventListener('closed', (ev) => {
    try {
      const data = JSON.parse((ev as MessageEvent).data);
      onEvent({
        type: 'closed',
        endedAt: String(data.endedAt ?? ''),
        reason: data.reason ? String(data.reason) : undefined,
      });
    } catch {
      // ignore
    }
  });

  source.addEventListener('ping', (ev) => {
    try {
      const data = JSON.parse((ev as MessageEvent).data);
      onEvent({ type: 'ping', t: Number(data.t ?? Date.now()) });
    } catch {
      // ignore
    }
  });

  return {
    close() {
      source.close();
    },
  };
}

/** Narrow helper: returns true if a message event carries a human reply. */
export function isHumanReplyMessage(
  metadata: Record<string, unknown>,
): metadata is HumanReplyMetadata & Record<string, unknown> {
  return (metadata as { source?: unknown }).source === 'human_reply';
}

/** Narrow helper: returns true if a message event carries a contact-form prompt. */
export function isContactFormPromptMessage(
  metadata: Record<string, unknown>,
): metadata is ContactFormPayload['metadata'] & Record<string, unknown> {
  return (metadata as { type?: unknown }).type === 'contact-form';
}
