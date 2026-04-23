import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Response } from 'express';

import { encodeEvent, streamBroker } from '../stream-broker.js';

function mockResponse(): Response & { written: string[] } {
  const written: string[] = [];
  return {
    written,
    write: vi.fn((chunk: string) => {
      written.push(chunk);
      return true;
    }),
    end: vi.fn(),
  } as unknown as Response & { written: string[] };
}

describe('encodeEvent', () => {
  it('encodes event + id + data as a single SSE frame with trailing blank line', () => {
    const frame = encodeEvent({
      event: 'message',
      id: 'msg-1',
      data: { foo: 'bar' },
    });
    expect(frame).toBe('event: message\nid: msg-1\ndata: {"foo":"bar"}\n\n');
  });

  it('omits the id line when id is undefined', () => {
    const frame = encodeEvent({ event: 'ping', data: { t: 123 } });
    expect(frame).toBe('event: ping\ndata: {"t":123}\n\n');
  });

  it('includes no chatforge-branded string anywhere (Rule 2)', () => {
    const frame = encodeEvent({
      event: 'message',
      id: 'msg-1',
      data: { content: 'hi from the team' },
    });
    expect(frame.toLowerCase()).not.toContain('chatforge');
  });
});

describe('streamBroker', () => {
  beforeEach(() => {
    // Drain any lingering subscribers between tests so count starts at 0.
    streamBroker.closeAll();
  });

  it('supports multiple subscribers on the same conversationId', () => {
    const a = mockResponse();
    const b = mockResponse();

    streamBroker.subscribe('conv-1', a);
    streamBroker.subscribe('conv-1', b);

    expect(streamBroker.subscriberCount('conv-1')).toBe(2);
  });

  it('fans out publish to every subscriber of the conversation', () => {
    const a = mockResponse();
    const b = mockResponse();
    const c = mockResponse();

    streamBroker.subscribe('conv-1', a);
    streamBroker.subscribe('conv-1', b);
    streamBroker.subscribe('conv-2', c);

    streamBroker.publish('conv-1', { event: 'message', id: 'm1', data: { x: 1 } });

    expect(a.written.length).toBe(1);
    expect(b.written.length).toBe(1);
    expect(c.written.length).toBe(0); // different conversation
  });

  it('cleans up on unsubscribe so subscriberCount returns zero', () => {
    const res = mockResponse();
    const unsubscribe = streamBroker.subscribe('conv-1', res);

    expect(streamBroker.subscriberCount('conv-1')).toBe(1);
    unsubscribe();
    expect(streamBroker.subscriberCount('conv-1')).toBe(0);
  });

  it('swallows per-connection write errors without crashing the fan-out', () => {
    const good = mockResponse();
    const bad = mockResponse();
    (bad.write as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('socket closed');
    });

    streamBroker.subscribe('conv-1', good);
    streamBroker.subscribe('conv-1', bad);

    expect(() =>
      streamBroker.publish('conv-1', { event: 'message', id: 'm1', data: {} }),
    ).not.toThrow();
    expect(good.written.length).toBe(1);
  });

  it('no-op publishes to a conversation with no subscribers', () => {
    expect(() =>
      streamBroker.publish('unknown', { event: 'message', data: {} }),
    ).not.toThrow();
  });
});
