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
  lead: {
    findMany: vi.fn(),
    count: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  leadAuditLog: {
    create: vi.fn().mockResolvedValue({}),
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
        config: {
          woocommerce: {
            url: 'https://shop.example.com',
            consumerKey: 'ck_test',
            consumerSecret: 'cs_test',
          },
        },
      });

      const result = await service.getIntegrationStatus('tenant-1');

      expect(result.platform).toBe('WOOCOMMERCE');
      expect(result.woocommerce.connected).toBe(true);
      expect(result.woocommerce.siteUrl).toBe('https://shop.example.com');
    });

    it('should show disconnected when no keys', async () => {
      mockDb.tenant.findUnique.mockResolvedValue({
        id: 'tenant-1',
        platform: 'CUSTOM',
        siteUrl: null,
        config: {},
      });

      const result = await service.getIntegrationStatus('tenant-1');

      expect(result.woocommerce.connected).toBe(false);
    });
  });

  describe('listLeadsForReview', () => {
    it('filters by tenant, unreviewed, score < 40', async () => {
      mockDb.lead.findMany.mockResolvedValue([{ id: 'lead-1', score: 25 }]);
      mockDb.lead.count.mockResolvedValue(1);

      const result = await service.listLeadsForReview('tenant-1', 50, 0);

      expect(result.total).toBe(1);
      expect(mockDb.lead.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tenantId: 'tenant-1', reviewed: false, score: { lt: 40 } },
          take: 50,
          skip: 0,
        }),
      );
    });

    it('caps limit at 200', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);
      mockDb.lead.count.mockResolvedValue(0);

      await service.listLeadsForReview('tenant-1', 500, 0);

      expect(mockDb.lead.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 200 }),
      );
    });
  });

  describe('reviewLead', () => {
    const baseLead = {
      id: 'lead-1',
      tenantId: 'tenant-1',
      conversationId: 'conv-1',
      name: 'Old Name',
      email: 'old@test.com',
      phone: null,
      organization: null,
      tags: [],
      productInterests: [],
      type: 'warm',
      priority: 'low',
      score: 15,
      scoreBreakdown: {},
      reviewed: false,
    };

    beforeEach(() => {
      mockDb.leadAuditLog.create.mockResolvedValue({});
    });

    it('approve action sets reviewed=true and writes audit log', async () => {
      mockDb.lead.findFirst.mockResolvedValue(baseLead);
      mockDb.lead.update.mockResolvedValue({ ...baseLead, reviewed: true });

      await service.reviewLead('tenant-1', 'lead-1', 'approve', 'user-1');

      expect(mockDb.lead.update).toHaveBeenCalledWith({
        where: { id: 'lead-1' },
        data: { reviewed: true },
      });
      expect(mockDb.leadAuditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: 'review_approve',
            payload: expect.objectContaining({ userId: 'user-1' }),
          }),
        }),
      );
    });

    it('reject action sets type=rejected and reviewed=true', async () => {
      mockDb.lead.findFirst.mockResolvedValue(baseLead);
      mockDb.lead.update.mockResolvedValue({ ...baseLead, type: 'rejected', reviewed: true });

      await service.reviewLead('tenant-1', 'lead-1', 'reject', 'user-1');

      expect(mockDb.lead.update).toHaveBeenCalledWith({
        where: { id: 'lead-1' },
        data: { type: 'rejected', reviewed: true },
      });
    });

    it('edit action applies corrections and recomputes score', async () => {
      mockDb.lead.findFirst.mockResolvedValue(baseLead);
      mockDb.lead.update.mockImplementation((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ ...baseLead, ...args.data }),
      );

      await service.reviewLead('tenant-1', 'lead-1', 'edit', 'user-1', {
        name: 'New Name',
        email: 'new@test.com',
        phone: '+919013788696',
      });

      const call = mockDb.lead.update.mock.calls[0]![0] as { data: Record<string, unknown> };
      expect(call.data['email']).toBe('new@test.com');
      expect(call.data['phone']).toBe('+919013788696');
      expect(call.data['reviewed']).toBe(true);
      // Email(15) + phone(20) + name(5) = 40 → contact threshold.
      expect(call.data['score']).toBe(40);
      expect(call.data['type']).toBe('contact');
    });

    it('throws when lead not found', async () => {
      mockDb.lead.findFirst.mockResolvedValue(null);

      await expect(
        service.reviewLead('tenant-1', 'missing', 'approve', 'user-1'),
      ).rejects.toThrow('Lead not found');
    });
  });
});
