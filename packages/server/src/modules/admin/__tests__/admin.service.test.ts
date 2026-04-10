import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AdminService } from '../admin.service.js';

const mockConversations = [
  {
    id: 'conv-1',
    visitorId: 'visitor-abc-123',
    startedAt: new Date('2026-04-10T10:00:00Z'),
    endedAt: null,
    metadata: {},
    messages: [{ content: 'Hello, I need help' }],
    _count: { messages: 5 },
  },
  {
    id: 'conv-2',
    visitorId: 'visitor-def-456',
    startedAt: new Date('2026-04-09T15:00:00Z'),
    endedAt: new Date('2026-04-09T15:30:00Z'),
    metadata: {},
    messages: [{ content: 'Thank you for your help' }],
    _count: { messages: 12 },
  },
];

const mockConversationDetail = {
  id: 'conv-1',
  visitorId: 'visitor-abc-123',
  tenantId: 'tenant-1',
  startedAt: new Date('2026-04-10T10:00:00Z'),
  endedAt: null,
  metadata: {},
  messages: [
    { id: 'msg-1', role: 'user', content: 'Hello', createdAt: new Date(), metadata: {} },
    { id: 'msg-2', role: 'assistant', content: 'Hi! How can I help?', createdAt: new Date(), metadata: {} },
  ],
};

const mockDb = {
  conversation: {
    findMany: vi.fn(),
    count: vi.fn(),
    findFirst: vi.fn(),
    groupBy: vi.fn(),
  },
  chatMessage: {
    findMany: vi.fn(),
  },
  knowledgeDocument: {
    findMany: vi.fn(),
    count: vi.fn(),
  },
  tenant: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  analyticsEvent: {
    findMany: vi.fn(),
    count: vi.fn(),
  },
};

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => mockDb,
}));

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    EMBEDDING_PROVIDER: 'openai',
    OPENAI_API_KEY: 'test-key',
    EMBEDDING_MODEL: 'text-embedding-3-small',
  }),
}));

vi.mock('../../../lib/index.js', () => ({
  createEmbeddingProvider: () => ({ embed: vi.fn(), embedBatch: vi.fn() }),
  createVectorStore: () => ({ search: vi.fn(), upsert: vi.fn(), deleteByDocument: vi.fn() }),
  chunkText: vi.fn(),
}));

describe('AdminService', () => {
  let service: AdminService;

  beforeEach(() => {
    service = new AdminService();
    vi.clearAllMocks();
  });

  describe('listConversations', () => {
    it('should return paginated conversations', async () => {
      mockDb.conversation.findMany.mockResolvedValue(mockConversations);
      mockDb.conversation.count.mockResolvedValue(2);

      const result = await service.listConversations('tenant-1', { page: 1, limit: 20 });

      expect(result.total).toBe(2);
      expect(result.conversations).toHaveLength(2);
      expect(result.conversations[0]!.id).toBe('conv-1');
      expect(result.conversations[0]!.messageCount).toBe(5);
      expect(result.conversations[0]!.lastMessage).toBe('Hello, I need help');
    });

    it('should handle empty results', async () => {
      mockDb.conversation.findMany.mockResolvedValue([]);
      mockDb.conversation.count.mockResolvedValue(0);

      const result = await service.listConversations('tenant-1', {});

      expect(result.total).toBe(0);
      expect(result.conversations).toHaveLength(0);
    });
  });

  describe('getConversation', () => {
    it('should return conversation with messages', async () => {
      mockDb.conversation.findFirst.mockResolvedValue(mockConversationDetail);

      const result = await service.getConversation('tenant-1', 'conv-1');

      expect(result.id).toBe('conv-1');
      expect(result.messages).toHaveLength(2);
      expect(result.messages[0]!.role).toBe('user');
    });

    it('should throw when not found', async () => {
      mockDb.conversation.findFirst.mockResolvedValue(null);

      await expect(service.getConversation('tenant-1', 'nonexistent')).rejects.toThrow(
        'Conversation not found',
      );
    });
  });

  describe('getKnowledgeDocuments', () => {
    it('should return documents for tenant', async () => {
      const mockDocs = [
        {
          id: 'doc-1',
          type: 'PRODUCT',
          title: 'Test Product',
          status: 'indexed',
          chunkCount: 3,
          sourceUrl: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];
      mockDb.knowledgeDocument.findMany.mockResolvedValue(mockDocs);

      const result = await service.getKnowledgeDocuments('tenant-1');

      expect(result).toHaveLength(1);
      expect(result[0]!.title).toBe('Test Product');
    });
  });

  describe('getIntegrationStatus', () => {
    it('should return integration status', async () => {
      mockDb.tenant.findUnique.mockResolvedValue({
        id: 'tenant-1',
        platform: 'WOOCOMMERCE',
        siteUrl: 'https://shop.example.com',
        settings: { woocommerceConsumerKey: 'ck_test' },
      });

      const result = await service.getIntegrationStatus('tenant-1');

      expect(result.platform).toBe('WOOCOMMERCE');
      expect(result.woocommerce.connected).toBe(true);
    });

    it('should show disconnected when no keys', async () => {
      mockDb.tenant.findUnique.mockResolvedValue({
        id: 'tenant-1',
        platform: 'CUSTOM',
        siteUrl: null,
        settings: {},
      });

      const result = await service.getIntegrationStatus('tenant-1');

      expect(result.woocommerce.connected).toBe(false);
    });
  });
});
