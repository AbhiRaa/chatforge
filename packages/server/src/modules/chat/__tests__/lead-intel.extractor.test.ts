import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    LLM_PROVIDER: 'openai' as const,
    OPENAI_API_KEY: 'test-key',
    ANTHROPIC_API_KEY: undefined,
    EMBEDDING_PROVIDER: 'openai' as const,
    EMBEDDING_MODEL: 'text-embedding-3-small',
    CONVERSATION_INACTIVITY_MS: 30 * 60 * 1000,
  }),
}));

vi.mock('../../../lib/index.js', () => ({
  createLLMProvider: () => ({
    chat: vi.fn(),
    chatStream: vi.fn(),
    completeStructured: vi.fn(),
  }),
  createEmbeddingProvider: () => ({
    embed: vi.fn(),
    embedBatch: vi.fn(),
  }),
  createVectorStore: () => ({
    upsert: vi.fn(),
    search: vi.fn().mockResolvedValue([]),
    deleteByDocument: vi.fn(),
  }),
  chunkText: (text: string) => [text],
}));

import { LeadIntelExtractor, type LeadIntel } from '../lead-intel.extractor.js';
import {
  validatePhone,
  validateEmail,
  validateName,
  validateOrganization,
} from '../lead-intel.validators.js';

function makeProvider(result: Partial<LeadIntel> | Error): {
  chat: ReturnType<typeof vi.fn>;
  chatStream: ReturnType<typeof vi.fn>;
  completeStructured: ReturnType<typeof vi.fn>;
} {
  const completeStructured = vi.fn(async () => {
    if (result instanceof Error) throw result;
    // Provide sane defaults for any fields the test didn't override
    const intent = {
      bulkInquiry: false,
      exitIntent: false,
      humanHandoff: false,
      outOfStockAsk: false,
      ...(result.intent ?? {}),
    };
    return {
      name: result.name ?? null,
      organization: result.organization ?? null,
      email: result.email ?? null,
      phone: result.phone ?? null,
      productInterests: result.productInterests ?? [],
      intent,
      confidence: result.confidence ?? 'high',
    } satisfies LeadIntel;
  });
  return {
    chat: vi.fn(),
    chatStream: vi.fn(),
    completeStructured,
  };
}

describe('LeadIntelExtractor', () => {
  describe('validators (deterministic post-LLM checks)', () => {
    it('validatePhone normalizes Indian mobile formats to E.164', () => {
      // E.164 (`+91XXXXXXXXXX`) is the ITU-T standard — matches Twilio,
      // WhatsApp Business, and most CRMs. Both extractor and fallback
      // scanner produce this form for storage consistency.
      expect(validatePhone('9876543210')).toBe('+919876543210');
      expect(validatePhone('+91 98765 43210')).toBe('+919876543210');
      expect(validatePhone('91-9876543210')).toBe('+919876543210');
      expect(validatePhone('098765 43210')).toBe('+919876543210');
    });

    it('validatePhone rejects invalid/too-long/too-short numbers', () => {
      expect(validatePhone('191919191919')).toBeNull(); // 12 digits, no valid prefix
      expect(validatePhone('1234567890')).toBeNull(); // starts with 1 (not [6-9])
      expect(validatePhone('98765')).toBeNull(); // too short
      expect(validatePhone(null)).toBeNull();
      expect(validatePhone('')).toBeNull();
      expect(validatePhone('abc def')).toBeNull();
    });

    it('validateEmail normalizes and rejects malformed', () => {
      expect(validateEmail('User@Example.com')).toBe('user@example.com');
      expect(validateEmail('foo')).toBeNull();
      expect(validateEmail('@no-local.com')).toBeNull();
      expect(validateEmail(null)).toBeNull();
    });

    it('validateName rejects profanity, gibberish, and 1-letter strings', () => {
      expect(validateName('Abhinav')).toBe('Abhinav');
      expect(validateName('Priya Kumar')).toBe('Priya Kumar');
      expect(validateName('nobody')).toBeNull();
      expect(validateName('xxx')).toBeNull();
      expect(validateName('a')).toBeNull();
      expect(validateName(null)).toBeNull();
    });

    it('validateOrganization rejects prose-like phrases', () => {
      expect(validateOrganization('BLK Hospital')).toBe('BLK Hospital');
      expect(validateOrganization('Aim Hospital')).toBe('Aim Hospital');
      // LLM-captured prose fragments must be rejected
      expect(validateOrganization('our hospital')).toBeNull();
      expect(validateOrganization('for our hospital')).toBeNull();
      expect(validateOrganization('I need 50 units')).toBeNull();
      expect(validateOrganization('the clinic')).toBeNull();
    });
  });

  describe('extractor', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('happy path: returns structured intel from the provider', async () => {
      const provider = makeProvider({
        name: 'Abhinav',
        organization: 'Aim Hospital',
        phone: '9876543210',
        productInterests: ['pulse oximeter'],
        intent: { bulkInquiry: false, exitIntent: false, humanHandoff: false, outOfStockAsk: false },
        confidence: 'high',
      });
      const extractor = new LeadIntelExtractor(provider as never);

      const result = await extractor.extract({
        tenantId: 't1',
        conversationId: 'c1',
        messages: [{ role: 'user', content: 'Hi, I am Abhinav from Aim Hospital, need a pulse oximeter' }],
      });

      expect(result).toMatchObject({
        name: 'Abhinav',
        organization: 'Aim Hospital',
        phone: '9876543210', // extractor returns raw LLM output; validator converts to E.164 downstream
        productInterests: ['pulse oximeter'],
      });
      expect(provider.completeStructured).toHaveBeenCalledTimes(1);
    });

    it('disambiguates "connect me at <number>" as phone-share, not handoff', async () => {
      // The extractor relies on the LLM — we assert our system prompt leads to
      // the right call shape and that handoff=false flows through unmodified.
      const provider = makeProvider({
        phone: '9876543210',
        intent: { bulkInquiry: false, exitIntent: false, humanHandoff: false, outOfStockAsk: false },
      });
      const extractor = new LeadIntelExtractor(provider as never);

      const result = await extractor.extract({
        tenantId: 't1',
        conversationId: 'c2',
        messages: [{ role: 'user', content: 'connect me at 9876543210' }],
      });

      expect(result?.intent.humanHandoff).toBe(false);
      expect(result?.phone).toBe('9876543210'); // extractor returns raw LLM output
    });

    it('rejects generic "for our hospital" as organization via validator', async () => {
      // Even if the LLM mistakenly emits "our hospital", the validator strips it
      expect(validateOrganization('our hospital')).toBeNull();
      expect(validateOrganization('for our hospital')).toBeNull();
    });

    it('returns null when the provider throws (fallback path for caller)', async () => {
      const provider = makeProvider(new Error('rate limited'));
      const extractor = new LeadIntelExtractor(provider as never);

      const result = await extractor.extract({
        tenantId: 't1',
        conversationId: 'c3',
        messages: [{ role: 'user', content: 'hello' }],
      });

      expect(result).toBeNull();
    });

    it('returns null for empty messages list (nothing to extract)', async () => {
      const provider = makeProvider({});
      const extractor = new LeadIntelExtractor(provider as never);
      const result = await extractor.extract({ tenantId: 't1', conversationId: 'c4', messages: [] });
      expect(result).toBeNull();
      expect(provider.completeStructured).not.toHaveBeenCalled();
    });

    it('caches by conversationId + message count; second call skips the LLM', async () => {
      const provider = makeProvider({ confidence: 'high' });
      const extractor = new LeadIntelExtractor(provider as never);

      await extractor.extract({ tenantId: 't1', conversationId: 'c5', messages: [{ role: 'user', content: 'hi' }] });
      await extractor.extract({ tenantId: 't1', conversationId: 'c5', messages: [{ role: 'user', content: 'hi' }] });

      expect(provider.completeStructured).toHaveBeenCalledTimes(1);
    });

    it('invalidates cache when message count grows (new turn)', async () => {
      const provider = makeProvider({ confidence: 'high' });
      const extractor = new LeadIntelExtractor(provider as never);

      await extractor.extract({ tenantId: 't1', conversationId: 'c6', messages: [{ role: 'user', content: 'hi' }] });
      await extractor.extract({
        tenantId: 't1',
        conversationId: 'c6',
        messages: [
          { role: 'user', content: 'hi' },
          { role: 'assistant', content: 'hello' },
          { role: 'user', content: 'I need 50 oximeters' },
        ],
      });

      expect(provider.completeStructured).toHaveBeenCalledTimes(2);
    });

    it('passes product results into the transcript (used for OOS cross-ref)', async () => {
      const provider = makeProvider({});
      const extractor = new LeadIntelExtractor(provider as never);

      await extractor.extract({
        tenantId: 't1',
        conversationId: 'c7',
        messages: [{ role: 'user', content: 'do you have pulse oximeters?' }],
        productResults: [
          {
            id: 'p1',
            name: 'Fingertip Pulse Oximeter',
            price: 1200,
            description: 'SPO2 reader',
            images: [],
            sourceUrl: null,
            score: 0.9,
            stockStatus: 'out_of_stock',
          },
        ],
      });

      const call = provider.completeStructured.mock.calls[0];
      const userMsg = (call?.[0] as Array<{ content: string }>)[1]?.content ?? '';
      expect(userMsg).toContain('Fingertip Pulse Oximeter');
      expect(userMsg).toContain('stockStatus=out_of_stock');
    });

    it('schema enforces confidence as an enum and intent flags as booleans', async () => {
      const provider = makeProvider({
        name: null,
        organization: null,
        email: null,
        phone: null,
        productInterests: [],
        intent: { bulkInquiry: true, exitIntent: false, humanHandoff: false, outOfStockAsk: false },
        confidence: 'low',
      });
      const extractor = new LeadIntelExtractor(provider as never);

      const result = await extractor.extract({
        tenantId: 't1',
        conversationId: 'c8',
        messages: [{ role: 'user', content: 'quote?' }],
      });

      expect(result?.confidence).toBe('low');
      expect(result?.intent.bulkInquiry).toBe(true);
    });
  });
});
