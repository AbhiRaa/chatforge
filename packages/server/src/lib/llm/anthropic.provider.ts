import Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import pino from 'pino';
import type { LLMMessage, LLMOptions, LLMProvider, LLMUsage, StructuredOptions } from './types.js';

const DEFAULT_MODEL = 'claude-haiku-4-5-20251001';
const DEFAULT_MAX_TOKENS = 1024;
const STRUCTURED_MAX_TOKENS = 2048;
const logger = pino({ name: 'anthropic-provider' });

function emitUsage(onUsage: LLMOptions['onUsage'], usage: LLMUsage | undefined): void {
  if (!onUsage || !usage) return;
  try {
    onUsage(usage);
  } catch (err) {
    logger.warn({ err }, 'onUsage callback threw; ignoring');
  }
}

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

    if (response.usage) {
      emitUsage(options?.onUsage, {
        input: response.usage.input_tokens,
        output: response.usage.output_tokens,
      });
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

    // Anthropic streams emit usage across two events:
    //   message_start   → usage.input_tokens (set once)
    //   message_delta   → usage.output_tokens (accumulates through the run)
    // Capture the latest values as the stream progresses and flush on exit.
    let inputTokens = 0;
    let outputTokens = 0;
    let usageSeen = false;

    try {
      for await (const event of stream) {
        if (event.type === 'message_start' && event.message.usage) {
          inputTokens = event.message.usage.input_tokens;
          outputTokens = event.message.usage.output_tokens ?? 0;
          usageSeen = true;
        } else if (event.type === 'message_delta' && event.usage) {
          outputTokens = event.usage.output_tokens;
          usageSeen = true;
        } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          yield event.delta.text;
        }
      }
    } finally {
      emitUsage(options?.onUsage, usageSeen ? { input: inputTokens, output: outputTokens } : undefined);
    }
  }

  async completeStructured<T>(
    messages: LLMMessage[],
    schema: z.ZodType<T>,
    options?: StructuredOptions,
  ): Promise<T> {
    const { systemPrompt, userMessages } = separateSystemMessages(messages);
    const toolName = options?.schemaName ?? 'structured_output';
    const jsonSchema = zodToJsonSchema(schema, {
      target: 'openApi3',
      $refStrategy: 'none',
    }) as Record<string, unknown>;

    const response = await this.client.messages.create({
      model: options?.model ?? DEFAULT_MODEL,
      max_tokens: options?.maxTokens ?? STRUCTURED_MAX_TOKENS,
      temperature: options?.temperature ?? 0,
      ...(systemPrompt ? { system: systemPrompt } : {}),
      messages: userMessages.map((msg) => ({
        role: msg.role as 'user' | 'assistant',
        content: msg.content,
      })),
      tools: [
        {
          name: toolName,
          description: 'Emit a structured result. Always call this tool exactly once.',
          input_schema: normalizeSchemaForAnthropic(jsonSchema),
        },
      ],
      tool_choice: { type: 'tool', name: toolName },
    });

    const toolBlock = response.content.find((block) => block.type === 'tool_use');
    if (!toolBlock || toolBlock.type !== 'tool_use') {
      throw new Error('Anthropic did not emit a tool_use block for structured completion');
    }

    return schema.parse(toolBlock.input);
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

/**
 * Anthropic's tool input_schema requires `type: "object"` at the top level.
 * Strip unsupported meta keys emitted by zod-to-json-schema (`$schema`, `definitions`).
 */
function normalizeSchemaForAnthropic(
  schema: Record<string, unknown>,
): { type: 'object'; properties?: Record<string, unknown>; required?: string[] } {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { $schema: _a, definitions: _b, ...rest } = schema;
  if (rest.type !== 'object') {
    // Wrap non-object schemas in an object under a `value` key. In practice our schemas are objects.
    return { type: 'object', properties: { value: rest }, required: ['value'] };
  }
  return rest as { type: 'object'; properties?: Record<string, unknown>; required?: string[] };
}
