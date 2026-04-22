import OpenAI from 'openai';
import { zodResponseFormat } from 'openai/helpers/zod';
import type { z } from 'zod';
import pino from 'pino';
import type { LLMMessage, LLMOptions, LLMProvider, LLMUsage, StructuredOptions } from './types.js';

const DEFAULT_MODEL = 'gpt-4o-mini';
const DEFAULT_STRUCTURED_MODEL = 'gpt-4o-mini';
const logger = pino({ name: 'openai-provider' });

function emitUsage(onUsage: LLMOptions['onUsage'], usage: LLMUsage | undefined): void {
  if (!onUsage || !usage) return;
  try {
    onUsage(usage);
  } catch (err) {
    logger.warn({ err }, 'onUsage callback threw; ignoring');
  }
}

export class OpenAIProvider implements LLMProvider {
  private readonly client: OpenAI;

  constructor(apiKey: string) {
    this.client = new OpenAI({ apiKey });
  }

  async chat(messages: LLMMessage[], options?: LLMOptions): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: options?.model ?? DEFAULT_MODEL,
      temperature: options?.temperature,
      max_tokens: options?.maxTokens,
      messages: messages.map((msg) => ({
        role: msg.role,
        content: msg.content,
      })),
    });

    const content = response.choices[0]?.message?.content;
    if (content === null || content === undefined) {
      throw new Error('OpenAI returned an empty response');
    }

    if (response.usage) {
      emitUsage(options?.onUsage, {
        input: response.usage.prompt_tokens,
        output: response.usage.completion_tokens,
      });
    }

    return content;
  }

  async *chatStream(messages: LLMMessage[], options?: LLMOptions): AsyncIterable<string> {
    const stream = await this.client.chat.completions.create({
      model: options?.model ?? DEFAULT_MODEL,
      temperature: options?.temperature,
      max_tokens: options?.maxTokens,
      stream: true,
      stream_options: { include_usage: true },
      messages: messages.map((msg) => ({
        role: msg.role,
        content: msg.content,
      })),
    });

    // With include_usage, OpenAI emits a final chunk with choices=[] and a
    // populated `usage` object. Capture it and invoke the callback once the
    // stream is fully consumed. The yielded text itself is unchanged.
    let capturedUsage: LLMUsage | undefined;

    try {
      for await (const chunk of stream) {
        if (chunk.usage) {
          capturedUsage = {
            input: chunk.usage.prompt_tokens,
            output: chunk.usage.completion_tokens,
          };
        }
        const delta = chunk.choices[0]?.delta?.content;
        if (delta) {
          yield delta;
        }
      }
    } finally {
      emitUsage(options?.onUsage, capturedUsage);
    }
  }

  async completeStructured<T>(
    messages: LLMMessage[],
    schema: z.ZodType<T>,
    options?: StructuredOptions,
  ): Promise<T> {
    const schemaName = options?.schemaName ?? 'structured_output';
    const response = await this.client.chat.completions.parse({
      model: options?.model ?? DEFAULT_STRUCTURED_MODEL,
      temperature: options?.temperature ?? 0,
      max_tokens: options?.maxTokens,
      messages: messages.map((msg) => ({
        role: msg.role,
        content: msg.content,
      })),
      response_format: zodResponseFormat(schema, schemaName),
    });

    const parsed = response.choices[0]?.message?.parsed;
    if (parsed === null || parsed === undefined) {
      const refusal = response.choices[0]?.message?.refusal;
      throw new Error(
        refusal ? `OpenAI refused structured completion: ${refusal}` : 'OpenAI returned no parsed structured output',
      );
    }

    return parsed as T;
  }
}
