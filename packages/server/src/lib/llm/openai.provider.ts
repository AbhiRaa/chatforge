import OpenAI from 'openai';
import { zodResponseFormat } from 'openai/helpers/zod';
import type { z } from 'zod';
import type { LLMMessage, LLMOptions, LLMProvider, StructuredOptions } from './types.js';

const DEFAULT_MODEL = 'gpt-4o-mini';
const DEFAULT_STRUCTURED_MODEL = 'gpt-4o-mini';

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

    return content;
  }

  async *chatStream(messages: LLMMessage[], options?: LLMOptions): AsyncIterable<string> {
    const stream = await this.client.chat.completions.create({
      model: options?.model ?? DEFAULT_MODEL,
      temperature: options?.temperature,
      max_tokens: options?.maxTokens,
      stream: true,
      messages: messages.map((msg) => ({
        role: msg.role,
        content: msg.content,
      })),
    });

    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) {
        yield delta;
      }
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
