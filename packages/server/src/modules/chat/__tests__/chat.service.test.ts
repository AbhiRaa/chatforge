import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ChatService } from '../chat.service.js';

const mockChat = vi.fn();
const mockChatStream = vi.fn();
const mockBuildContext = vi.fn();

const mockConversationCreate = vi.fn();
const mockConversationFindFirst = vi.fn();
const mockConversationFindMany = vi.fn();
const mockMessageCreate = vi.fn();
const mockMessageFindMany = vi.fn();

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    LLM_PROVIDER: 'openai' as const,
    OPENAI_API_KEY: 'test-key',
    ANTHROPIC_API_KEY: undefined,
    EMBEDDING_PROVIDER: 'openai' as const,
    EMBEDDING_MODEL: 'text-embedding-3-small',
  }),
}));

vi.mock('../../../lib/index.js', () => ({
  createLLMProvider: () => ({
    chat: mockChat,
    chatStream: mockChatStream,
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

vi.mock('../../knowledge/knowledge.service.js', () => ({
  KnowledgeService: class {
    buildContext = mockBuildContext;
  },
}));

vi.mock('../../usage/usage.service.js', () => ({
  UsageService: class {
    trackMessage = vi.fn().mockResolvedValue(undefined);
  },
}));

const mockLeadCapture = vi.fn().mockResolvedValue({ id: 'lead-1' });
vi.mock('../../lead/lead.service.js', () => ({
  LeadService: class {
    capture = mockLeadCapture;
  },
}));

const mockLeadFindFirst = vi.fn();
const mockLeadCreate = vi.fn();
const mockConversationUpdate = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    conversation: {
      create: mockConversationCreate,
      findFirst: mockConversationFindFirst,
      findMany: mockConversationFindMany,
      update: mockConversationUpdate,
    },
    chatMessage: {
      create: mockMessageCreate,
      findMany: mockMessageFindMany,
      findFirst: vi.fn().mockResolvedValue(null),
    },
    lead: {
      findFirst: mockLeadFindFirst,
      create: mockLeadCreate,
    },
  }),
}));

vi.mock('@chatforge/core', () => ({
  generateId: () => 'test-uuid',
  HTTP_STATUS: { OK: 200, NOT_FOUND: 404 },
  MAX_MESSAGE_LENGTH: 4000,
}));

describe('ChatService', () => {
  let service: ChatService;

  const tenantConfig = { name: 'Test Store', contactInfo: 'support@test.com' };

  beforeEach(() => {
    vi.clearAllMocks();
    service = new ChatService();
    mockLeadFindFirst.mockResolvedValue(null);
  });

  describe('sendMessage', () => {
    it('creates conversation, retrieves context, calls LLM, stores messages', async () => {
      const conversation = {
        id: 'conv-1',
        tenantId: 'tenant-1',
        visitorId: 'visitor-1',
        metadata: {},
        startedAt: new Date(),
        endedAt: null,
      };

      mockConversationFindFirst.mockResolvedValue(null);
      mockConversationCreate.mockResolvedValue(conversation);
      mockMessageFindMany.mockResolvedValue([]);
      mockBuildContext.mockResolvedValue({
        context: 'Product A costs $50',
        sources: [{ id: 'chunk-1', documentId: 'doc-1', score: 0.9 }],
      });
      mockChat.mockResolvedValue('Product A costs $50. Let me know if you need anything else!');
      mockMessageCreate.mockResolvedValueOnce({ id: 'msg-1', role: 'user' }).mockResolvedValueOnce({
        id: 'msg-2',
        conversationId: 'conv-1',
        role: 'assistant',
        content: 'Product A costs $50. Let me know if you need anything else!',
        metadata: {},
        createdAt: new Date(),
      });

      const result = await service.sendMessage(
        'tenant-1',
        { message: 'How much is Product A?', visitorId: 'visitor-1' },
        tenantConfig,
      );

      expect(result.conversation.id).toBe('conv-1');
      expect(result.message.role).toBe('assistant');
      expect(result.sources).toHaveLength(1);
      expect(mockBuildContext).toHaveBeenCalledWith('tenant-1', 'How much is Product A?');
    });

    it('includes tenant name and contact info in system prompt', async () => {
      mockConversationFindFirst.mockResolvedValue(null);
      mockConversationCreate.mockResolvedValue({
        id: 'conv-1',
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        metadata: {},
        startedAt: new Date(),
        endedAt: null,
      });
      mockMessageFindMany.mockResolvedValue([]);
      mockBuildContext.mockResolvedValue({ context: 'context', sources: [] });
      mockChat.mockResolvedValue('response');
      mockMessageCreate.mockResolvedValue({
        id: 'msg-1',
        conversationId: 'conv-1',
        role: 'assistant',
        content: 'response',
        metadata: {},
        createdAt: new Date(),
      });

      await service.sendMessage('tenant-1', { message: 'hello', visitorId: 'v-1' }, tenantConfig);

      const systemMessage = mockChat.mock.calls[0]![0]![0] as { role: string; content: string };
      expect(systemMessage.role).toBe('system');
      expect(systemMessage.content).toContain("Test Store's");
      expect(systemMessage.content).toContain('support@test.com');
    });

    it('resumes existing conversation by sessionId', async () => {
      const existingConv = {
        id: 'conv-existing',
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        metadata: {},
        startedAt: new Date(),
        endedAt: null,
      };

      mockConversationFindFirst.mockResolvedValue(existingConv);
      mockMessageFindMany.mockResolvedValue([
        { role: 'user', content: 'previous question' },
        { role: 'assistant', content: 'previous answer' },
      ]);
      mockBuildContext.mockResolvedValue({ context: '', sources: [] });
      mockChat.mockResolvedValue('follow-up answer');
      mockMessageCreate.mockResolvedValue({
        id: 'msg-3',
        conversationId: 'conv-existing',
        role: 'assistant',
        content: 'follow-up answer',
        metadata: {},
        createdAt: new Date(),
      });

      const result = await service.sendMessage(
        'tenant-1',
        { message: 'follow up', visitorId: 'v-1', sessionId: 'conv-existing' },
        tenantConfig,
      );

      expect(result.conversation.id).toBe('conv-existing');
      expect(mockConversationCreate).not.toHaveBeenCalled();
    });
  });

  describe('sendMessageStream', () => {
    it('returns async iterable that yields tokens', async () => {
      mockConversationFindFirst.mockResolvedValue(null);
      mockConversationCreate.mockResolvedValue({
        id: 'conv-1',
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        metadata: {},
        startedAt: new Date(),
        endedAt: null,
      });
      mockMessageFindMany.mockResolvedValue([]);
      mockBuildContext.mockResolvedValue({ context: 'test context', sources: [] });
      mockMessageCreate.mockResolvedValue({ id: 'msg-1' });

      async function* fakeStream() {
        yield 'Hello';
        yield ' World';
      }
      mockChatStream.mockReturnValue(fakeStream());

      const { conversationId, stream } = await service.sendMessageStream(
        'tenant-1',
        { message: 'hello', visitorId: 'v-1' },
        tenantConfig,
      );

      expect(conversationId).toBe('conv-1');

      const tokens: string[] = [];
      for await (const token of stream) {
        tokens.push(token);
      }

      expect(tokens).toEqual(['Hello', ' World']);
      expect(mockMessageCreate).toHaveBeenCalledTimes(2);
    });
  });

  describe('getConversation', () => {
    it('returns conversation with messages', async () => {
      const conversation = {
        id: 'conv-1',
        tenantId: 'tenant-1',
        messages: [{ id: 'msg-1', content: 'hello' }],
      };
      mockConversationFindFirst.mockResolvedValue(conversation);

      const result = await service.getConversation('tenant-1', 'conv-1');
      expect(result.id).toBe('conv-1');
      expect(result.messages).toHaveLength(1);
    });

    it('throws 404 when conversation not found', async () => {
      mockConversationFindFirst.mockResolvedValue(null);

      await expect(service.getConversation('tenant-1', 'conv-x')).rejects.toThrow(
        'Conversation conv-x not found',
      );
    });

    it('enforces tenant isolation when retrieving conversations', async () => {
      mockConversationFindFirst.mockResolvedValue(null);

      await expect(service.getConversation('tenant-B', 'conv-1')).rejects.toThrow();

      expect(mockConversationFindFirst).toHaveBeenCalledWith({
        where: { id: 'conv-1', tenantId: 'tenant-B' },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
      });
    });
  });

  describe('human handoff', () => {
    beforeEach(() => {
      mockConversationFindFirst.mockResolvedValue(null);
      mockConversationCreate.mockResolvedValue({
        id: 'conv-1',
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        metadata: {},
        startedAt: new Date(),
        endedAt: null,
      });
      mockMessageCreate.mockResolvedValue({ id: 'msg-1' });
      mockConversationUpdate.mockResolvedValue({});
    });

    it('detects handoff request phrases', async () => {
      const result = await service.sendMessageStream(
        'tenant-1',
        { message: 'I want to talk to a human', visitorId: 'v-1' },
        { ...tenantConfig, handoffContact: '+91-8588855749' },
      );

      expect(result.needsHandoff).toBe(true);

      const tokens: string[] = [];
      for await (const token of result.stream) {
        tokens.push(token);
      }

      expect(tokens.join('')).toContain('connect you with our team');
    });

    it('marks conversation as needs_human', async () => {
      const result = await service.sendMessageStream(
        'tenant-1',
        { message: 'speak to someone please', visitorId: 'v-1' },
        { ...tenantConfig, handoffContact: '+91-8588855749' },
      );

      // Consume the stream
      for await (const _token of result.stream) { /* no-op */ }

      expect(mockConversationUpdate).toHaveBeenCalledWith({
        where: { id: 'conv-1' },
        data: { metadata: { needsHuman: true } },
      });
    });

    it('includes handoff contact info in response', async () => {
      const result = await service.sendMessageStream(
        'tenant-1',
        { message: 'connect me to real person', visitorId: 'v-1' },
        { ...tenantConfig, handoffContact: '+91-9999999999' },
      );

      const tokens: string[] = [];
      for await (const token of result.stream) {
        tokens.push(token);
      }

      expect(tokens.join('')).toContain('+91-9999999999');
    });
  });

  describe('lead capture', () => {
    beforeEach(() => {
      mockConversationFindFirst.mockResolvedValue(null);
      mockConversationCreate.mockResolvedValue({
        id: 'conv-1',
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        metadata: {},
        startedAt: new Date(),
        endedAt: null,
      });
      mockMessageFindMany.mockResolvedValue([]);
      mockBuildContext.mockResolvedValue({ context: 'test', sources: [] });
      mockLeadFindFirst.mockResolvedValue(null);
      mockLeadCreate.mockResolvedValue({ id: 'lead-1' });
      mockMessageCreate.mockResolvedValue({ id: 'msg-1' });
      mockConversationUpdate.mockResolvedValue({});
    });

    it('captures email from user messages via scan', async () => {
      // mockMessageFindMany is called for:
      // 1. getConversationHistory (take 10, desc)
      // 2. countFailedAttempts (role: assistant, take 5)
      // 3. chatMessage.findMany in lead capture scan (role: user)
      mockMessageFindMany
        .mockResolvedValueOnce([]) // getConversationHistory
        .mockResolvedValueOnce([]) // countFailedAttempts
        .mockResolvedValueOnce([{ content: 'my email is user@test.com', role: 'user' }]); // scanConversationMessagesForLeadData

      async function* fakeStream() {
        yield 'Thanks for sharing!';
      }
      mockChatStream.mockReturnValue(fakeStream());

      const result = await service.sendMessageStream(
        'tenant-1',
        { message: 'my email is user@test.com', visitorId: 'v-1' },
        tenantConfig,
      );

      // Consume stream
      for await (const _token of result.stream) { /* no-op */ }

      expect(mockLeadCapture).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 'tenant-1',
          email: 'user@test.com',
          type: 'contact',
        }),
      );
    });

    it('captures warm lead with product interest', async () => {
      // mockMessageFindMany is called for:
      // 1. getConversationHistory
      // 2. countFailedAttempts
      // 3. chatMessage.findMany in lead capture scan
      mockMessageFindMany
        .mockResolvedValueOnce([]) // getConversationHistory
        .mockResolvedValueOnce([]) // countFailedAttempts
        .mockResolvedValueOnce([{ content: 'I need a stethoscope', role: 'user' }]); // scan

      async function* fakeStream() {
        yield 'Here are some stethoscopes!';
      }
      mockChatStream.mockReturnValue(fakeStream());

      const result = await service.sendMessageStream(
        'tenant-1',
        { message: 'I need a stethoscope', visitorId: 'v-1' },
        tenantConfig,
      );

      // Consume stream
      for await (const _token of result.stream) { /* no-op */ }

      expect(mockLeadCapture).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 'tenant-1',
          type: 'warm',
          productInterests: expect.arrayContaining(['stethoscope']),
        }),
      );
    });

    it('captures customer lead from customerData', async () => {
      mockMessageFindMany
        .mockResolvedValueOnce([]) // getConversationHistory
        .mockResolvedValueOnce([]) // countFailedAttempts
        .mockResolvedValueOnce([{ content: 'hi', role: 'user' }]); // scan

      async function* fakeStream() {
        yield 'Hello!';
      }
      mockChatStream.mockReturnValue(fakeStream());

      const result = await service.sendMessageStream(
        'tenant-1',
        {
          message: 'hi',
          visitorId: 'v-1',
          customerData: {
            id: 123,
            email: 'customer@test.com',
            firstName: 'John',
            lastName: 'Doe',
            phone: '9876543210',
          },
        },
        tenantConfig,
      );

      // Consume stream
      for await (const _token of result.stream) { /* no-op */ }

      expect(mockLeadCapture).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 'tenant-1',
          email: 'customer@test.com',
          name: 'John Doe',
          type: 'customer',
          priority: 'high',
          source: 'auto_customer',
        }),
      );
    });
  });

  describe('product recommendations', () => {
    beforeEach(() => {
      mockConversationFindFirst.mockResolvedValue(null);
      mockConversationCreate.mockResolvedValue({
        id: 'conv-1',
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        metadata: {},
        startedAt: new Date(),
        endedAt: null,
      });
      mockMessageFindMany.mockResolvedValue([]);
      mockBuildContext.mockResolvedValue({ context: 'test', sources: [] });
      mockMessageCreate.mockResolvedValue({ id: 'msg-1' });
      mockLeadFindFirst.mockResolvedValue(null);
      mockConversationUpdate.mockResolvedValue({});
    });

    it('includes product results when product intent detected', async () => {
      const products = [
        { id: 'p1', name: 'Stethoscope Pro', price: 1500, description: 'Premium', images: [], sourceUrl: 'http://test.com/p1', score: 0.95, stockStatus: 'in_stock' },
      ];

      const mockSearch = vi.fn().mockResolvedValue(products);
      service.setProductSearchService({ searchProducts: mockSearch });

      async function* fakeStream() {
        yield 'I recommend the Stethoscope Pro.';
      }
      mockChatStream.mockReturnValue(fakeStream());

      const result = await service.sendMessageStream(
        'tenant-1',
        { message: 'looking for a stethoscope', visitorId: 'v-1' },
        tenantConfig,
      );

      expect(result.products).toBeDefined();
      expect(result.products).toHaveLength(1);
      expect(result.products![0]!.name).toBe('Stethoscope Pro');
      expect(mockSearch).toHaveBeenCalledWith('tenant-1', 'looking for a stethoscope', 3);
    });

    it('does not search products for non-product queries', async () => {
      const mockSearch = vi.fn().mockResolvedValue([]);
      service.setProductSearchService({ searchProducts: mockSearch });

      async function* fakeStream() {
        yield 'We accept COD.';
      }
      mockChatStream.mockReturnValue(fakeStream());

      const result = await service.sendMessageStream(
        'tenant-1',
        { message: 'Do you accept cash on delivery?', visitorId: 'v-1' },
        tenantConfig,
      );

      for await (const _token of result.stream) { /* no-op */ }

      // No product intent in "Do you accept cash on delivery?"
      expect(mockSearch).not.toHaveBeenCalled();
      expect(result.products).toBeUndefined();
    });

    it('includes product context in system prompt when products found', async () => {
      const products = [
        { id: 'p1', name: 'BP Monitor', price: 2000, description: 'Digital', images: [], sourceUrl: 'http://test.com/p1', score: 0.9, stockStatus: 'in_stock' },
      ];

      service.setProductSearchService({ searchProducts: vi.fn().mockResolvedValue(products) });

      async function* fakeStream() {
        yield 'The BP Monitor is great.';
      }
      mockChatStream.mockReturnValue(fakeStream());

      await service.sendMessageStream(
        'tenant-1',
        { message: 'I need a blood pressure monitor', visitorId: 'v-1' },
        tenantConfig,
      );

      // Check system prompt includes product context
      const systemMessage = mockChatStream.mock.calls[0]?.[0]?.[0] as { role: string; content: string } | undefined;
      expect(systemMessage?.content).toContain('BP Monitor');
      expect(systemMessage?.content).toContain('Product Recommendations');
    });
  });

  describe('multi-language system prompt', () => {
    it('includes language rules in system prompt', async () => {
      mockConversationFindFirst.mockResolvedValue(null);
      mockConversationCreate.mockResolvedValue({
        id: 'conv-1', tenantId: 'tenant-1', visitorId: 'v-1',
        metadata: {}, startedAt: new Date(), endedAt: null,
      });
      mockMessageFindMany.mockResolvedValue([]);
      mockBuildContext.mockResolvedValue({ context: 'test', sources: [] });
      mockChat.mockResolvedValue('response');
      mockMessageCreate.mockResolvedValue({ id: 'msg-1', conversationId: 'conv-1', role: 'assistant', content: 'response', metadata: {}, createdAt: new Date() });

      await service.sendMessage('tenant-1', { message: 'hello', visitorId: 'v-1' }, tenantConfig);

      const systemMessage = mockChat.mock.calls[0]![0]![0] as { role: string; content: string };
      expect(systemMessage.content).toContain('Language Rules');
      expect(systemMessage.content).toContain('You MUST respond in **English**');
      expect(systemMessage.content).toContain('Hindi');
      expect(systemMessage.content).toContain('Hinglish');
      expect(systemMessage.content).toContain('Do NOT switch languages');
    });

    it('includes smart FAQ understanding rules', async () => {
      mockConversationFindFirst.mockResolvedValue(null);
      mockConversationCreate.mockResolvedValue({
        id: 'conv-1', tenantId: 'tenant-1', visitorId: 'v-1',
        metadata: {}, startedAt: new Date(), endedAt: null,
      });
      mockMessageFindMany.mockResolvedValue([]);
      mockBuildContext.mockResolvedValue({ context: 'test', sources: [] });
      mockChat.mockResolvedValue('response');
      mockMessageCreate.mockResolvedValue({ id: 'msg-1', conversationId: 'conv-1', role: 'assistant', content: 'response', metadata: {}, createdAt: new Date() });

      await service.sendMessage('tenant-1', { message: 'hello', visitorId: 'v-1' }, tenantConfig);

      const systemMessage = mockChat.mock.calls[0]![0]![0] as { role: string; content: string };
      expect(systemMessage.content).toContain('Understanding Queries');
      expect(systemMessage.content).toContain('COD');
      expect(systemMessage.content).toContain('cash on delivery');
    });
  });

  describe('detection functions', () => {
    it('detectExitIntent detects goodbye phrases', async () => {
      const { detectExitIntent } = await import('../chat.service.js');

      expect(detectExitIntent('bye')).toBe(true);
      expect(detectExitIntent('ok thanks')).toBe(true);
      expect(detectExitIntent('dhanyavaad')).toBe(true);
      expect(detectExitIntent('chalo bye')).toBe(true);
      expect(detectExitIntent('I need a stethoscope')).toBe(false);
      expect(detectExitIntent('hello')).toBe(false);
    });

    it('detectBulkInquiry detects bulk signals', async () => {
      const { detectBulkInquiry } = await import('../chat.service.js');

      expect(detectBulkInquiry(['I need bulk order of stethoscopes'])).toBe(true);
      expect(detectBulkInquiry(['We need this for our hospital'])).toBe(true);
      expect(detectBulkInquiry(['Can you send a quotation?'])).toBe(true);
      expect(detectBulkInquiry(['I need 50 units of oximeters'])).toBe(true);
      expect(detectBulkInquiry(['I need 100 stethoscopes'])).toBe(true);
      expect(detectBulkInquiry(['I want one stethoscope'])).toBe(false);
      expect(detectBulkInquiry(['What is your return policy?'])).toBe(false);
    });

    it('detectBulkInquiry detects quantity patterns', async () => {
      const { detectBulkInquiry } = await import('../chat.service.js');

      expect(detectBulkInquiry(['We need 25 pieces of thermometers'])).toBe(true);
      expect(detectBulkInquiry(['Need 15 units'])).toBe(true);
      expect(detectBulkInquiry(['I want 3 units'])).toBe(false); // <10 doesn't match
    });

    it('scanConversationMessagesForLeadData extracts data across messages', async () => {
      const { scanConversationMessagesForLeadData } = await import('../chat.service.js');

      const messages = [
        { content: 'I need a stethoscope', role: 'user' },
        { content: 'Here is a stethoscope', role: 'assistant' },
        { content: 'My name is John Doe', role: 'user' },
        { content: 'Nice to meet you', role: 'assistant' },
        { content: 'My email is john@test.com and phone 9876543210', role: 'user' },
      ];

      const result = scanConversationMessagesForLeadData(messages);

      expect(result.email).toBe('john@test.com');
      expect(result.phone).toBe('9876543210');
      expect(result.name).toBe('John Doe');
      expect(result.productInterests).toContain('stethoscope');
    });

    it('scanConversationMessagesForLeadData handles WhatsApp numbers', async () => {
      const { scanConversationMessagesForLeadData } = await import('../chat.service.js');

      const messages = [
        { content: 'my whatsapp number is 9876543210', role: 'user' },
      ];

      const result = scanConversationMessagesForLeadData(messages);
      expect(result.phone).toBe('9876543210');
    });

    it('scanConversationMessagesForLeadData detects Hindi name patterns', async () => {
      const { scanConversationMessagesForLeadData } = await import('../chat.service.js');

      const messages = [
        { content: 'Mera naam Rahul Kumar', role: 'user' },
      ];

      const result = scanConversationMessagesForLeadData(messages);
      expect(result.name).toBe('Rahul Kumar');
    });
  });

  describe('system prompt enhancements', () => {
    it('includes lead capture strategy by default', async () => {
      const { buildSystemPrompt } = await import('../chat.service.js');

      const prompt = buildSystemPrompt({
        tenantName: 'Test',
        context: 'context',
      });

      expect(prompt).toContain('Lead Capture Strategy');
      expect(prompt).toContain('When to capture');
      expect(prompt).toContain('How to capture');
    });

    it('includes lead status when hasContactInfo is true', async () => {
      const { buildSystemPrompt } = await import('../chat.service.js');

      const prompt = buildSystemPrompt({
        tenantName: 'Test',
        context: 'context',
        hasContactInfo: true,
      });

      expect(prompt).toContain('Lead Status');
      expect(prompt).toContain('already shared their contact information');
      expect(prompt).not.toContain('Lead Capture Strategy');
    });

    it('includes bulk inquiry section when hasBulkInquiry is true', async () => {
      const { buildSystemPrompt } = await import('../chat.service.js');

      const prompt = buildSystemPrompt({
        tenantName: 'Test',
        context: 'context',
        hasBulkInquiry: true,
      });

      expect(prompt).toContain('Institutional/Bulk Inquiry');
      expect(prompt).toContain('custom quotation');
    });

    it('includes out-of-stock section', async () => {
      const { buildSystemPrompt } = await import('../chat.service.js');

      const prompt = buildSystemPrompt({
        tenantName: 'Test',
        context: 'context',
        outOfStockProducts: ['Stethoscope Pro', 'BP Monitor'],
      });

      expect(prompt).toContain('Stock Notifications');
      expect(prompt).toContain('Stethoscope Pro');
      expect(prompt).toContain('BP Monitor');
    });

    it('includes exit capture section', async () => {
      const { buildSystemPrompt } = await import('../chat.service.js');

      const prompt = buildSystemPrompt({
        tenantName: 'Test',
        context: 'context',
        isExitIntent: true,
      });

      expect(prompt).toContain('Exit Capture');
      expect(prompt).toContain('Before you go');
    });

    it('includes customer context when customerName provided', async () => {
      const { buildSystemPrompt } = await import('../chat.service.js');

      const prompt = buildSystemPrompt({
        tenantName: 'Test',
        context: 'context',
        customerName: 'Rahul',
      });

      expect(prompt).toContain('Customer Context');
      expect(prompt).toContain('Rahul');
    });

    it('suppresses lead capture sections when leadCaptureAsked is true', async () => {
      const { buildSystemPrompt } = await import('../chat.service.js');

      const prompt = buildSystemPrompt({
        tenantName: 'Test',
        context: 'context',
        leadCaptureAsked: true,
        isExitIntent: true,
        hasBulkInquiry: true,
        outOfStockProducts: ['Product A'],
      });

      expect(prompt).not.toContain('Lead Capture Strategy');
      expect(prompt).not.toContain('Exit Capture');
      expect(prompt).not.toContain('Institutional/Bulk Inquiry');
      expect(prompt).not.toContain('Stock Notifications');
    });
  });
});
