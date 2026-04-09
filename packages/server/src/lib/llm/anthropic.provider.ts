import Anthropic from '@anthropic-ai/sdk';
import type { LLMMessage, LLMOptions, LLMProvider } from './types.js';

const DEFAULT_MODEL = 'claude-haiku-4-5-20251001';
const DEFAULT_MAX_TOKENS = 1024;

export class AnthropicProvider implements LLMProvider {
  private readonly client: Anthropic;

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey });
  }

  async chat(messages: LLMMessage[], options?: LLMOptions): Promise<string> {
    const { systemPrompt, userMessages } = separateSystemMessages(messages);

    const response = await this.client.messages.create({
      model: options?.model ?? DEFAULT_MODEL,
      max_tokens: options?.maxTokens ?? DEFAULT_MAX_TOKENS,
      temperature: options?.temperature,
      ...(systemPrompt ? { system: systemPrompt } : {}),
      messages: userMessages.map((msg) => ({
        role: msg.role as 'user' | 'assistant',
        content: msg.content,
      })),
    });

    const block = response.content[0];
    if (!block || block.type !== 'text') {
      throw new Error('Anthropic returned an empty response');
    }

    return block.text;
  }

  async *chatStream(messages: LLMMessage[], options?: LLMOptions): AsyncIterable<string> {
    const { systemPrompt, userMessages } = separateSystemMessages(messages);

    const stream = this.client.messages.stream({
      model: options?.model ?? DEFAULT_MODEL,
      max_tokens: options?.maxTokens ?? DEFAULT_MAX_TOKENS,
      temperature: options?.temperature,
      ...(systemPrompt ? { system: systemPrompt } : {}),
      messages: userMessages.map((msg) => ({
        role: msg.role as 'user' | 'assistant',
        content: msg.content,
      })),
    });

    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        yield event.delta.text;
      }
    }
  }
}

function separateSystemMessages(messages: LLMMessage[]): {
  systemPrompt: string | undefined;
  userMessages: LLMMessage[];
} {
  const systemMessages = messages.filter((msg) => msg.role === 'system');
  const userMessages = messages.filter((msg) => msg.role !== 'system');

  const systemPrompt =
    systemMessages.length > 0 ? systemMessages.map((msg) => msg.content).join('\n\n') : undefined;

  return { systemPrompt, userMessages };
}
