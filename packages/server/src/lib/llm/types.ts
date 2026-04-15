import type { z } from 'zod';

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface StructuredOptions extends LLMOptions {
  /** Identifier for the schema, used as the tool/response-format name. Should be snake_case. */
  schemaName?: string;
}

export interface LLMProvider {
  chat(messages: LLMMessage[], options?: LLMOptions): Promise<string>;
  chatStream(messages: LLMMessage[], options?: LLMOptions): AsyncIterable<string>;
  /**
   * Structured completion. Returns a value validated against the given Zod schema.
   * Implementations should use their provider's native structured-output mechanism
   * (OpenAI response_format / Anthropic tool-use) for best reliability.
   * Throws on unparseable output or Zod validation failure — callers should handle.
   */
  completeStructured<T>(
    messages: LLMMessage[],
    schema: z.ZodType<T>,
    options?: StructuredOptions,
  ): Promise<T>;
}
