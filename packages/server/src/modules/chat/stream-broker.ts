import type { Response } from 'express';
import pino from 'pino';

const logger = pino({ name: 'stream-broker' });

export interface StreamEvent {
  /** SSE `event:` field. Callers should use a stable taxonomy (message,
   *  agent-takeover, closed) so widget listeners can dispatch on it. */
  event: string;
  /** SSE `id:` field. Used by EventSource for Last-Event-ID replay on
   *  reconnect; pass a stable server-side id (ChatMessage.id works). */
  id?: string | null;
  /** Payload serialized to JSON on the `data:` line. */
  data: unknown;
}

/**
 * In-memory fan-out for the persistent chat SSE channel (TODO-220 Commit 7).
 * Single-node correct by design — the server container ships on a
 * single-process deploy (Hostinger v1) with no PM2 clustering, so every
 * subscriber lives in one Set per conversationId. If we horizontally scale,
 * Redis pub/sub replaces this module behind the same public interface
 * (tracked as out-of-scope in TODO-220).
 *
 * Multi-subscriber per conversation is intentional: the same visitor across
 * two browser tabs shares a `visitorId` (localStorage) and therefore a
 * `conversationId` — both tabs should receive each agent reply.
 */
class StreamBroker {
  private readonly subs = new Map<string, Set<Response>>();

  /**
   * Register a subscriber. Returns an unsubscribe thunk the caller wires to
   * `req.on('close', ...)` so dropped connections are cleaned up.
   */
  subscribe(conversationId: string, res: Response): () => void {
    let set = this.subs.get(conversationId);
    if (!set) {
      set = new Set();
      this.subs.set(conversationId, set);
    }
    set.add(res);
    return () => this.unsubscribe(conversationId, res);
  }

  private unsubscribe(conversationId: string, res: Response): void {
    const set = this.subs.get(conversationId);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) this.subs.delete(conversationId);
  }

  /**
   * Write an SSE event to every live subscriber of the conversation. Swallows
   * per-connection write errors — a dropped socket's `close` listener will
   * clean up its entry; no need to re-throw into the caller's happy path.
   */
  publish(conversationId: string, event: StreamEvent): void {
    const set = this.subs.get(conversationId);
    if (!set || set.size === 0) return;
    const frame = encodeEvent(event);
    for (const res of set) {
      try {
        res.write(frame);
      } catch (err) {
        logger.warn(
          { err, conversationId },
          'stream-broker write failed; connection will self-clean on close',
        );
      }
    }
  }

  /** Count subscribers — used by tests. */
  subscriberCount(conversationId: string): number {
    return this.subs.get(conversationId)?.size ?? 0;
  }

  /** Graceful shutdown: end all open streams so Express can exit cleanly. */
  closeAll(): void {
    for (const [, set] of this.subs) {
      for (const res of set) {
        try {
          res.end();
        } catch {
          // best-effort
        }
      }
    }
    this.subs.clear();
  }
}

export function encodeEvent(event: StreamEvent): string {
  let frame = `event: ${event.event}\n`;
  if (event.id) frame += `id: ${event.id}\n`;
  frame += `data: ${JSON.stringify(event.data)}\n\n`;
  return frame;
}

/**
 * Singleton used by both the stream endpoint (subscriber side) and the admin
 * reply endpoint (publisher side, Commit 9). Module-scoped so the same
 * instance is shared process-wide; tests can import and introspect via
 * `subscriberCount`.
 */
export const streamBroker = new StreamBroker();
