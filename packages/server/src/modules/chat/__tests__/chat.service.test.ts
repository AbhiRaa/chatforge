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

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    conversation: {
      create: mockConversationCreate,
      findFirst: mockConversationFindFirst,
      findMany: mockConversationFindMany,
    },
    chatMessage: {
      create: mockMessageCreate,
      findMany: mockMessageFindMany,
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
      expect(systemMessage.content).toContain("Test Store's assistant");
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
});
