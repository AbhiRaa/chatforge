import { describe, it, expect, vi } from 'vitest';
import { createSSEParser } from '../api/sse-parser';

describe('createSSEParser', () => {
  it('parses a complete SSE data line', () => {
    const chunks: unknown[] = [];
    const parse = createSSEParser((chunk) => chunks.push(chunk));

    parse('data: {"token":"Hello"}\n\n');

    expect(chunks).toEqual([{ token: 'Hello' }]);
  });

  it('parses multiple chunks in a single string', () => {
    const chunks: unknown[] = [];
    const parse = createSSEParser((chunk) => chunks.push(chunk));

    parse('data: {"token":"Hello"}\n\ndata: {"token":" world"}\n\n');

    expect(chunks).toEqual([{ token: 'Hello' }, { token: ' world' }]);
  });

  it('handles split data across calls (buffering)', () => {
    const chunks: unknown[] = [];
    const parse = createSSEParser((chunk) => chunks.push(chunk));

    parse('data: {"tok');
    expect(chunks).toHaveLength(0);

    parse('en":"split"}\n\n');
    expect(chunks).toEqual([{ token: 'split' }]);
  });

  it('parses done message with conversationId', () => {
    const chunks: unknown[] = [];
    const parse = createSSEParser((chunk) => chunks.push(chunk));

    parse('data: {"done":true,"conversationId":"abc-123"}\n\n');

    expect(chunks).toEqual([{ done: true, conversationId: 'abc-123' }]);
  });

  it('parses error message', () => {
    const chunks: unknown[] = [];
    const parse = createSSEParser((chunk) => chunks.push(chunk));

    parse('data: {"error":"Rate limit exceeded"}\n\n');

    expect(chunks).toEqual([{ error: 'Rate limit exceeded' }]);
  });

  it('ignores empty lines', () => {
    const chunks: unknown[] = [];
    const parse = createSSEParser((chunk) => chunks.push(chunk));

    parse('\n\n\ndata: {"token":"ok"}\n\n');

    expect(chunks).toEqual([{ token: 'ok' }]);
  });

  it('ignores malformed JSON', () => {
    const chunks: unknown[] = [];
    const parse = createSSEParser((chunk) => chunks.push(chunk));

    parse('data: {broken json}\n\ndata: {"token":"ok"}\n\n');

    expect(chunks).toEqual([{ token: 'ok' }]);
  });

  it('ignores lines without data: prefix', () => {
    const chunks: unknown[] = [];
    const parse = createSSEParser((chunk) => chunks.push(chunk));

    parse('event: message\ndata: {"token":"ok"}\n\n');

    expect(chunks).toEqual([{ token: 'ok' }]);
  });

  it('handles streaming tokens one at a time', () => {
    const chunks: unknown[] = [];
    const parse = createSSEParser((chunk) => chunks.push(chunk));

    const tokens = ['The', ' order', ' is', ' on', ' its', ' way'];
    for (const token of tokens) {
      parse(`data: {"token":"${token}"}\n\n`);
    }

    expect(chunks).toHaveLength(6);
    expect(chunks.map((c) => (c as { token: string }).token)).toEqual(tokens);
  });

  it('handles partial line at end of buffer', () => {
    const chunks: unknown[] = [];
    const parse = createSSEParser((chunk) => chunks.push(chunk));

    parse('data: {"token":"a"}\n\ndata: {"to');
    expect(chunks).toHaveLength(1);

    parse('ken":"b"}\n\n');
    expect(chunks).toHaveLength(2);
    expect(chunks[1]).toEqual({ token: 'b' });
  });

  it('callback is called for each chunk independently', () => {
    const callback = vi.fn();
    const parse = createSSEParser(callback);

    parse('data: {"token":"x"}\n\ndata: {"done":true,"conversationId":"id"}\n\n');

    expect(callback).toHaveBeenCalledTimes(2);
    expect(callback).toHaveBeenNthCalledWith(1, { token: 'x' });
    expect(callback).toHaveBeenNthCalledWith(2, { done: true, conversationId: 'id' });
  });
});
