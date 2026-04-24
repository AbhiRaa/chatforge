import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockOpenAICreate = vi.fn();
const mockAnthropicCreate = vi.fn();
const mockAnthropicStream = vi.fn();

vi.mock('openai', () => {
  return {
    default: class {
      chat = {
        completions: {
          create: mockOpenAICreate,
          parse: vi.fn(),
        },
      };
    },
  };
});

vi.mock('@anthropic-ai/sdk', () => {
  return {
    default: class {
      messages = {
        create: mockAnthropicCreate,
        stream: mockAnthropicStream,
      };
    },
  };
});

import { OpenAIProvider } from '../openai.provider.js';
import { AnthropicProvider } from '../anthropic.provider.js';

async function* asyncIterableOf<T>(items: T[]): AsyncIterable<T> {
  for (const item of items) yield item;
}

describe('OpenAIProvider usage capture', () => {
  let provider: OpenAIProvider;

  beforeEach(() => {
    vi.clearAllMocks();
    provider = new OpenAIProvider('test-key');
  });

  it('invokes onUsage with prompt/completion tokens on non-streaming chat', async () => {
    mockOpenAICreate.mockResolvedValueOnce({
      choices: [{ message: { content: 'hello' } }],
      usage: { prompt_tokens: 42, completion_tokens: 17, total_tokens: 59 },
    });

    const captured: Array<{ input: number; output: number }> = [];
    const content = await provider.chat([{ role: 'user', content: 'hi' }], {
      onUsage: (u) => captured.push(u),
    });

    expect(content).toBe('hello');
    expect(captured).toEqual([{ input: 42, output: 17 }]);
  });

  it('skips onUsage when response has no usage block', async () => {
    mockOpenAICreate.mockResolvedValueOnce({
      choices: [{ message: { content: 'hello' } }],
      // no usage field
    });

    const onUsage = vi.fn();
    await provider.chat([{ role: 'user', content: 'hi' }], { onUsage });

    expect(onUsage).not.toHaveBeenCalled();
  });

  it('invokes onUsage from the final stream chunk with include_usage', async () => {
    mockOpenAICreate.mockResolvedValueOnce(
      asyncIterableOf([
        { choices: [{ delta: { content: 'hel' } }] },
        { choices: [{ delta: { content: 'lo' } }] },
        // Final usage chunk: empty choices, usage populated
        { choices: [], usage: { prompt_tokens: 55, completion_tokens: 2, total_tokens: 57 } },
      ]),
    );

    const captured: Array<{ input: number; output: number }> = [];
    const chunks: string[] = [];
    for await (const chunk of provider.chatStream([{ role: 'user', content: 'hi' }], {
      onUsage: (u) => captured.push(u),
    })) {
      chunks.push(chunk);
    }

    expect(chunks.join('')).toBe('hello');
    expect(captured).toEqual([{ input: 55, output: 2 }]);

    const streamArgs = mockOpenAICreate.mock.calls[0]![0];
    expect(streamArgs.stream).toBe(true);
    expect(streamArgs.stream_options).toEqual({ include_usage: true });
  });

  it('does not break chat when onUsage throws', async () => {
    mockOpenAICreate.mockResolvedValueOnce({
      choices: [{ message: { content: 'ok' } }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });

    const content = await provider.chat([{ role: 'user', content: 'hi' }], {
      onUsage: () => {
        throw new Error('callback boom');
      },
    });

    expect(content).toBe('ok');
  });
});

describe('AnthropicProvider usage capture', () => {
  let provider: AnthropicProvider;

  beforeEach(() => {
    vi.clearAllMocks();
    provider = new AnthropicProvider('test-key');
  });

  it('invokes onUsage from message_start + message_delta events when streaming', async () => {
    mockAnthropicStream.mockReturnValueOnce(
      asyncIterableOf([
        { type: 'message_start', message: { usage: { input_tokens: 120, output_tokens: 0 } } },
        { type: 'content_block_delta', delta: { type: 'text_delta', text: 'hi ' } },
        { type: 'content_block_delta', delta: { type: 'text_delta', text: 'there' } },
        { type: 'message_delta', usage: { output_tokens: 34 } },
      ]),
    );

    const captured: Array<{ input: number; output: number }> = [];
    const chunks: string[] = [];
    for await (const chunk of provider.chatStream([{ role: 'user', content: 'hi' }], {
      onUsage: (u) => captured.push(u),
    })) {
      chunks.push(chunk);
    }

    expect(chunks.join('')).toBe('hi there');
    expect(captured).toEqual([{ input: 120, output: 34 }]);
  });

  it('invokes onUsage on non-streaming chat', async () => {
    mockAnthropicCreate.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'hi' }],
      usage: { input_tokens: 9, output_tokens: 3 },
    });

    const captured: Array<{ input: number; output: number }> = [];
    await provider.chat([{ role: 'user', content: 'hi' }], {
      onUsage: (u) => captured.push(u),
    });

    expect(captured).toEqual([{ input: 9, output: 3 }]);
  });
});
