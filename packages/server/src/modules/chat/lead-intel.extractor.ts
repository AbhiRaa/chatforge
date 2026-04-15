import pino from 'pino';
import { z } from 'zod';

import { parseEnv } from '../../config/env.js';
import { createLLMProvider, type LLMProvider, type LLMMessage } from '../../lib/index.js';
import type { ProductSearchResult } from './productSearch.service.js';

const logger = pino({ name: 'lead-intel-extractor' });

/**
 * Structured lead intelligence extracted from a conversation.
 * The LLM proposes raw values; `lead-intel.validators.ts` normalizes them
 * before they flow into the Lead table.
 */
export const LeadIntelSchema = z.object({
  name: z.string().nullable().describe('Full name if the user explicitly shared it; otherwise null.'),
  organization: z
    .string()
    .nullable()
    .describe(
      'Named company, hospital, clinic, lab, institute. Null if the user only said something generic like "for our hospital" without naming it.',
    ),
  email: z
    .string()
    .nullable()
    .describe('Raw email exactly as the user typed it. Server re-validates format. Do not invent.'),
  phone: z
    .string()
    .nullable()
    .describe('Raw phone/WhatsApp number exactly as the user typed it. Server re-validates.'),
  productInterests: z
    .array(z.string().max(100))
    .max(20)
    .describe(
      'Products, categories, or items the user showed interest in. Do NOT include products the bot merely offered. Up to 20 items.',
    ),
  intent: z.object({
    bulkInquiry: z
      .boolean()
      .describe('User is asking about institutional/wholesale/quote/B2B purchase (e.g., 10+ units, quotation, tender).'),
    exitIntent: z
      .boolean()
      .describe('User is ending the conversation (bye, thanks, chalo bye, dhanyavaad, bas itna hi).'),
    humanHandoff: z
      .boolean()
      .describe(
        'User is EXPLICITLY asking to talk to a human/agent/support person. "Connect me AT <number>" or "reach me on whatsapp" are NOT handoff — that is the user sharing a contact.',
      ),
    outOfStockAsk: z
      .boolean()
      .describe('User is asking about an out-of-stock product or wants a notify-when-available alert.'),
  }),
  confidence: z
    .enum(['high', 'medium', 'low'])
    .describe('Self-assessment. Use "low" when the conversation is too short or ambiguous to extract reliably.'),
});

export type LeadIntel = z.infer<typeof LeadIntelSchema>;

const SYSTEM_PROMPT = `You extract structured lead data from an e-commerce chat.
Return JSON that matches the schema exactly. The context is a medical-equipment
webshop chat assistant; users are B2C buyers, hospitals, clinics, labs, doctors.

Rules:
- humanHandoff=true ONLY when the user explicitly asks to speak to a human, agent,
  support person, or customer service. "Connect me at <number>" or "call me on
  whatsapp 98XXXXXXXX" is the user SHARING a contact — it is NOT a handoff request.
- organization is null unless the user actually NAMES a company/hospital/clinic.
  A generic phrase like "for our hospital" or "for my clinic" is NOT an org name.
  Correct obvious typos in org names (e.g., "Aim hosptial" → "Aim Hospital").
- email/phone — copy EXACTLY as typed. Do not invent digits or fix typos. The
  server validates format and will reject invalid values.
- name — only when clearly introduced ("my name is X", "I'm X", "this is X",
  signed off as X). Never guess from the email local-part.
- productInterests — categories or product names the USER showed interest in,
  not items the assistant merely offered. Examples: "pulse oximeter",
  "wheelchair", "BP monitor". Normalize to lowercase singular form.
- Handle Hindi/Hinglish/English/code-switched input. "thanks bye", "dhanyavaad",
  "bas itna hi", "chalo bye", "ok bhai bye" are all exitIntent=true.
- bulkInquiry=true for "I need 50 X", "need bulk", "for our hospital",
  "need a quotation", "GST invoice", "wholesale rate", "purchase order".
- outOfStockAsk=true if the user asks whether a product is available, in stock,
  or wants a notification when back in stock.
- confidence="low" when the conversation has fewer than 2 user messages or is
  too ambiguous to extract anything reliable. Still return the other fields as
  null/empty/false — don't guess.`;

interface LRUCache<K, V> {
  get(key: K): V | undefined;
  set(key: K, value: V): void;
}

function createLRU<K, V>(capacity: number): LRUCache<K, V> {
  const map = new Map<K, V>();
  return {
    get(key: K): V | undefined {
      const value = map.get(key);
      if (value === undefined) return undefined;
      // Touch: move to end
      map.delete(key);
      map.set(key, value);
      return value;
    },
    set(key: K, value: V): void {
      if (map.has(key)) map.delete(key);
      map.set(key, value);
      if (map.size > capacity) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
      }
    },
  };
}

export interface ExtractInput {
  /** Tenant owning the conversation — included in the cache key for isolation. */
  tenantId: string;
  conversationId: string;
  messages: Array<{ content: string; role: string }>;
  /** The assistant's latest response (not yet persisted). Optional — pass when running post-stream. */
  lastAssistantResponse?: string;
  /** Product catalog results returned in this turn, used for OOS cross-reference. */
  productResults?: ProductSearchResult[];
  /** Cache key; defaults to `${tenantId}:${conversationId}:${messageCount}`. */
  cacheKey?: string;
}

export class LeadIntelExtractor {
  private readonly llm: LLMProvider;
  private readonly cache: LRUCache<string, LeadIntel>;

  constructor(llm?: LLMProvider, cacheSize = 200) {
    if (llm) {
      this.llm = llm;
    } else {
      const env = parseEnv();
      const apiKey =
        env.LLM_PROVIDER === 'openai' ? (env.OPENAI_API_KEY ?? '') : (env.ANTHROPIC_API_KEY ?? '');
      this.llm = createLLMProvider(env.LLM_PROVIDER, apiKey);
    }
    this.cache = createLRU<string, LeadIntel>(cacheSize);
  }

  /**
   * Extract structured lead intel from the conversation.
   * Returns null on any failure — the caller should fall back to legacy regex scan.
   * NEVER throws; errors are logged and swallowed so chat flow is never blocked.
   */
  async extract(input: ExtractInput): Promise<LeadIntel | null> {
    if (input.messages.length === 0) return null;

    const cacheKey =
      input.cacheKey ?? `${input.tenantId}:${input.conversationId}:${input.messages.length}`;
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const transcript = this.buildTranscript(input);

    const messages: LLMMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: transcript },
    ];

    try {
      const result = await this.llm.completeStructured(messages, LeadIntelSchema, {
        schemaName: 'lead_intel',
        temperature: 0,
      });
      this.cache.set(cacheKey, result);
      return result;
    } catch (err) {
      logger.warn(
        {
          conversationId: input.conversationId,
          err: err instanceof Error ? err.message : String(err),
        },
        'Lead intel extraction failed — falling back to legacy scan',
      );
      return null;
    }
  }

  private buildTranscript(input: ExtractInput): string {
    const lines: string[] = [];
    for (const m of input.messages) {
      const who = m.role === 'user' ? 'User' : m.role === 'assistant' ? 'Assistant' : m.role;
      lines.push(`${who}: ${m.content}`);
    }
    if (input.lastAssistantResponse) {
      lines.push(`Assistant: ${input.lastAssistantResponse}`);
    }
    let transcript = `Conversation transcript:\n${lines.join('\n')}`;

    if (input.productResults && input.productResults.length > 0) {
      const productLines = input.productResults
        .map(
          (p) =>
            `- ${p.name}${p.stockStatus ? ` (stockStatus=${p.stockStatus})` : ''}`,
        )
        .join('\n');
      transcript += `\n\nProducts mentioned/retrieved this turn:\n${productLines}`;
    }

    return transcript;
  }
}
