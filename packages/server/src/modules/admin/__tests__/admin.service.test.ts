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
    leads: [],
    _count: { messages: 5 },
  },
  {
    id: 'conv-2',
    visitorId: 'visitor-def-456',
    startedAt: new Date('2026-04-09T15:00:00Z'),
    endedAt: new Date('2026-04-09T15:30:00Z'),
    metadata: { needsHuman: true },
    messages: [{ content: 'Thank you for your help' }],
    leads: [{ id: 'lead-42', score: 70, email: 'jane@example.com' }],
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
  leads: [],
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
    findFirst: vi.fn(),
    count: vi.fn(),
    groupBy: vi.fn(),
    aggregate: vi.fn(),
  },
  knowledgeChunk: {
    findMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  knowledgeHit: {
    groupBy: vi.fn().mockResolvedValue([]),
    createMany: vi.fn(),
    deleteMany: vi.fn(),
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
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  leadAuditLog: {
    create: vi.fn().mockResolvedValue({}),
  },
  product: {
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

const mockIngest = vi.fn();
const mockDeleteDocument = vi.fn();
const mockReingest = vi.fn();
const mockUpdateDocumentMetadata = vi.fn();

vi.mock('../../knowledge/knowledge.service.js', () => ({
  KnowledgeService: vi.fn().mockImplementation(() => ({
    ingest: mockIngest,
    deleteDocument: mockDeleteDocument,
    reingest: mockReingest,
    updateDocumentMetadata: mockUpdateDocumentMetadata,
  })),
}));

const mockEnqueueWebhook = vi.fn().mockResolvedValue('job-id-1');

vi.mock('../../lead/webhook.worker.js', () => ({
  enqueueWebhook: (...args: unknown[]) => mockEnqueueWebhook(...args),
}));

describe('AdminService', () => {
  let service: AdminService;

  beforeEach(() => {
    service = new AdminService();
    vi.clearAllMocks();
  });

  describe('listConversations', () => {
    beforeEach(() => {
      // count is called 5x per listConversations: total, active, ended, handoff, withLead
      mockDb.conversation.count.mockReset();
      mockDb.conversation.count
        .mockResolvedValueOnce(2)
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(1);
    });

    it('returns paginated conversations with per-row annotations', async () => {
      mockDb.conversation.findMany.mockResolvedValue(mockConversations);

      const result = await service.listConversations('tenant-1', { page: 1, limit: 20 });

      expect(result.total).toBe(2);
      expect(result.conversations).toHaveLength(2);

      const [first, second] = result.conversations;
      expect(first!.id).toBe('conv-1');
      expect(first!.messageCount).toBe(5);
      expect(first!.lastMessage).toBe('Hello, I need help');
      expect(first!.needsHuman).toBe(false);
      expect(first!.hasLead).toBe(false);
      expect(first!.leadId).toBeNull();
      expect(first!.durationMs).toBeNull(); // still active

      expect(second!.needsHuman).toBe(true);
      expect(second!.hasLead).toBe(true);
      expect(second!.leadId).toBe('lead-42');
      expect(second!.email).toBe('jane@example.com');
      expect(second!.durationMs).toBe(30 * 60 * 1000);
      // No lead ⇒ email falls back to null on the first row.
      expect(first!.email).toBeNull();

      expect(result.counts).toEqual({
        total: 2,
        active: 1,
        ended: 1,
        handoff: 1,
        withLead: 1,
      });
    });

    it('handles empty results', async () => {
      mockDb.conversation.count.mockReset();
      mockDb.conversation.count.mockResolvedValue(0);
      mockDb.conversation.findMany.mockResolvedValue([]);

      const result = await service.listConversations('tenant-1', {});

      expect(result.total).toBe(0);
      expect(result.conversations).toHaveLength(0);
      expect(result.counts.total).toBe(0);
    });

    it('applies status=active filter', async () => {
      mockDb.conversation.findMany.mockResolvedValue([]);

      await service.listConversations('tenant-1', { status: 'active' });

      const call = mockDb.conversation.findMany.mock.calls[0]![0] as {
        where: Record<string, unknown>;
      };
      expect(call.where['endedAt']).toBeNull();
    });

    it('applies status=ended filter', async () => {
      mockDb.conversation.findMany.mockResolvedValue([]);

      await service.listConversations('tenant-1', { status: 'ended' });

      const call = mockDb.conversation.findMany.mock.calls[0]![0] as {
        where: Record<string, unknown>;
      };
      expect(call.where['endedAt']).toEqual({ not: null });
    });

    it('applies handoff=true filter via JSON path', async () => {
      mockDb.conversation.findMany.mockResolvedValue([]);

      await service.listConversations('tenant-1', { handoff: true });

      const call = mockDb.conversation.findMany.mock.calls[0]![0] as {
        where: Record<string, unknown>;
      };
      expect(call.where['metadata']).toEqual({ path: ['needsHuman'], equals: true });
    });

    it('applies hasLead=true filter via relation', async () => {
      mockDb.conversation.findMany.mockResolvedValue([]);

      await service.listConversations('tenant-1', { hasLead: true });

      const call = mockDb.conversation.findMany.mock.calls[0]![0] as {
        where: Record<string, unknown>;
      };
      expect(call.where['leads']).toEqual({ some: {} });
    });

    it('widens search to visitorId OR message content, case-insensitive', async () => {
      mockDb.conversation.findMany.mockResolvedValue([]);

      await service.listConversations('tenant-1', { search: 'stethoscope' });

      const call = mockDb.conversation.findMany.mock.calls[0]![0] as {
        where: { OR?: unknown[] };
      };
      expect(call.where.OR).toEqual([
        { visitorId: { contains: 'stethoscope', mode: 'insensitive' } },
        {
          messages: {
            some: { content: { contains: 'stethoscope', mode: 'insensitive' } },
          },
        },
      ]);
    });

    it('truncates lastMessage to 200 chars', async () => {
      const longText = 'x'.repeat(400);
      mockDb.conversation.findMany.mockResolvedValue([
        {
          id: 'conv-long',
          visitorId: 'v',
          startedAt: new Date(),
          endedAt: null,
          metadata: {},
          messages: [{ content: longText }],
          leads: [],
          _count: { messages: 1 },
        },
      ]);

      const result = await service.listConversations('tenant-1', {});
      expect(result.conversations[0]!.lastMessage).toHaveLength(200);
    });
  });

  describe('getConversation', () => {
    it('returns conversation with lead, handoff, uncertainCount, duration computed', async () => {
      const started = new Date('2026-04-10T10:00:00Z');
      const ended = new Date('2026-04-10T10:20:00Z');
      mockDb.conversation.findFirst.mockResolvedValue({
        id: 'conv-1',
        visitorId: 'visitor-abc-123',
        tenantId: 'tenant-1',
        startedAt: started,
        endedAt: ended,
        metadata: { needsHuman: true },
        messages: [
          { id: 'm1', role: 'user', content: 'Hi', createdAt: started, metadata: {} },
          {
            id: 'm2',
            role: 'assistant',
            content: 'Not sure',
            createdAt: new Date(started.getTime() + 2000),
            metadata: { uncertain: true },
          },
          {
            id: 'm3',
            role: 'assistant',
            content: 'Still not sure',
            createdAt: new Date(started.getTime() + 4000),
            metadata: { uncertain: true },
          },
        ],
        leads: [
          {
            id: 'lead-42',
            name: 'Jane',
            email: 'jane@example.com',
            phone: null,
            organization: null,
            score: 72,
            scoreBreakdown: { email: 15, bulkInquiry: 15, productInterest: 10, handoff: 20 },
            priority: 'high',
            type: 'contact',
            tags: ['bulk_inquiry', 'exit_intent'],
            productInterests: ['stethoscope'],
            reviewed: false,
            createdAt: new Date(),
          },
        ],
      });

      const result = await service.getConversation('tenant-1', 'conv-1');

      expect(result.id).toBe('conv-1');
      expect(result.messages).toHaveLength(3);
      expect(result.handoff).toBe(true);
      expect(result.uncertainCount).toBe(2);
      expect(result.durationMs).toBe(20 * 60 * 1000);
      expect(result.lead).not.toBeNull();
      expect(result.lead!.id).toBe('lead-42');
      expect(result.lead!.score).toBe(72);
      expect(result.lead!.scoreBreakdown).toEqual({
        email: 15,
        bulkInquiry: 15,
        productInterest: 10,
        handoff: 20,
      });
      expect(result.lead!.tags).toEqual(['bulk_inquiry', 'exit_intent']);
      expect(result.lead!.productInterests).toEqual(['stethoscope']);
    });

    it('returns null lead and 0 uncertainCount when none', async () => {
      mockDb.conversation.findFirst.mockResolvedValue(mockConversationDetail);

      const result = await service.getConversation('tenant-1', 'conv-1');

      expect(result.lead).toBeNull();
      expect(result.handoff).toBe(false);
      expect(result.uncertainCount).toBe(0);
      expect(result.durationMs).toBeNull();
    });

    it('throws when not found', async () => {
      mockDb.conversation.findFirst.mockResolvedValue(null);

      await expect(service.getConversation('tenant-1', 'nonexistent')).rejects.toThrow(
        'Conversation not found',
      );
    });
  });

  describe('exportConversations', () => {
    const baseRow = {
      id: 'conv-1',
      visitorId: 'visitor-abc',
      startedAt: new Date('2026-04-10T10:00:00Z'),
      endedAt: new Date('2026-04-10T10:30:00Z'),
      metadata: { needsHuman: false },
      messages: [
        { id: 'm1', role: 'user', content: 'hello', createdAt: new Date('2026-04-10T10:00:01Z'), feedback: null },
        { id: 'm2', role: 'assistant', content: 'hi!', createdAt: new Date('2026-04-10T10:00:02Z'), feedback: null },
      ],
      leads: [{ id: 'lead-1', email: 'a@b.com', score: 72, type: 'contact', priority: 'high' }],
      _count: { messages: 2 },
    };
    const basePayload = {
      format: 'csv' as const,
      range: 'all' as const,
      include: { messages: true, visitor: true, leadScores: true, feedback: false },
    };

    it('produces a CSV with header + scalar columns per conversation', async () => {
      mockDb.conversation.findMany.mockResolvedValue([baseRow]);

      const result = await service.exportConversations('tenant-1', basePayload);

      expect(result.contentType).toBe('text/csv; charset=utf-8');
      expect(result.filename).toMatch(/^conversations-\d{4}-\d{2}-\d{2}\.csv$/);
      expect(result.rowCount).toBe(1);
      const lines = result.body.split('\n');
      expect(lines[0]).toContain('id,visitorId,startedAt');
      expect(lines[0]).toContain('leadEmail');
      expect(lines[1]).toContain('conv-1');
      expect(lines[1]).toContain('a@b.com');
    });

    it('produces JSON with nested messages when messages include is on', async () => {
      mockDb.conversation.findMany.mockResolvedValue([baseRow]);

      const result = await service.exportConversations('tenant-1', {
        ...basePayload,
        format: 'json',
      });

      expect(result.contentType).toContain('application/json');
      const parsed = JSON.parse(result.body);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].messages).toHaveLength(2);
      expect(parsed[0].messages[0].role).toBe('user');
      expect(parsed[0].leadEmail).toBe('a@b.com');
    });

    it('produces JSONL with one row per line', async () => {
      mockDb.conversation.findMany.mockResolvedValue([baseRow, { ...baseRow, id: 'conv-2' }]);

      const result = await service.exportConversations('tenant-1', {
        ...basePayload,
        format: 'jsonl',
      });

      const lines = result.body.split('\n');
      expect(lines).toHaveLength(2);
      expect(JSON.parse(lines[0]!).id).toBe('conv-1');
      expect(JSON.parse(lines[1]!).id).toBe('conv-2');
    });

    it('scopes every export by tenantId', async () => {
      mockDb.conversation.findMany.mockResolvedValue([]);

      await service.exportConversations('tenant-42', basePayload);

      const call = mockDb.conversation.findMany.mock.calls[0]![0] as {
        where: { tenantId: string };
      };
      expect(call.where.tenantId).toBe('tenant-42');
    });

    it('ids override filters + range when provided', async () => {
      mockDb.conversation.findMany.mockResolvedValue([]);

      await service.exportConversations('tenant-1', {
        ...basePayload,
        range: '7d',
        ids: ['id-1', 'id-2'],
        filters: { status: 'active', handoff: true },
      });

      const call = mockDb.conversation.findMany.mock.calls[0]![0] as {
        where: Record<string, unknown>;
      };
      expect(call.where['id']).toEqual({ in: ['id-1', 'id-2'] });
      // filters + range ignored when ids present
      expect(call.where['endedAt']).toBeUndefined();
      expect(call.where['metadata']).toBeUndefined();
      expect(call.where['startedAt']).toBeUndefined();
    });

    it('applies date-range filter when range = 7d', async () => {
      mockDb.conversation.findMany.mockResolvedValue([]);
      const before = Date.now();

      await service.exportConversations('tenant-1', { ...basePayload, range: '7d' });

      const call = mockDb.conversation.findMany.mock.calls[0]![0] as {
        where: { startedAt?: { gte?: Date } };
      };
      expect(call.where.startedAt?.gte).toBeInstanceOf(Date);
      // gte should be ~7 days before `before`, within a second tolerance.
      const gteMs = call.where.startedAt!.gte!.getTime();
      const expected = before - 7 * 86_400_000;
      expect(Math.abs(gteMs - expected)).toBeLessThan(2_000);
    });

    it('omits lead columns when leadScores include is off', async () => {
      mockDb.conversation.findMany.mockResolvedValue([baseRow]);

      const result = await service.exportConversations('tenant-1', {
        ...basePayload,
        include: { messages: false, visitor: true, leadScores: false, feedback: false },
      });

      expect(result.body.split('\n')[0]).not.toContain('leadEmail');
    });
  });

  describe('exportLeads', () => {
    const baseLead = {
      id: 'lead-1',
      conversationId: 'conv-1',
      type: 'b2b',
      priority: 'high',
      score: 85,
      webhookStatus: 'delivered',
      webhookRetryCount: 0,
      reviewed: false,
      createdAt: new Date('2026-04-20T10:00:00Z'),
      name: 'Rohan Gupta',
      email: 'rohan@blk.com',
      phone: null,
      organization: 'BLK Hospital',
      interestedProduct: null,
      productInterests: ['wheelchair'],
      tags: ['bulk_inquiry', 'exit_intent'],
      scoreBreakdown: { email: 15, phone: 20, organization: 20, bulkInquiry: 15 },
    };
    const basePayload = {
      format: 'csv' as const,
      range: 'all' as const,
      include: { contact: true, interests: true, signals: true, scoreBreakdown: false },
    };

    it('produces a CSV with contact + interests + signals columns', async () => {
      mockDb.lead.findMany.mockResolvedValue([baseLead]);

      const result = await service.exportLeads('tenant-1', basePayload);

      expect(result.contentType).toBe('text/csv; charset=utf-8');
      expect(result.filename).toMatch(/^leads-\d{4}-\d{2}-\d{2}\.csv$/);
      expect(result.rowCount).toBe(1);
      const lines = result.body.split('\n');
      expect(lines[0]).toContain('email');
      expect(lines[0]).toContain('productInterests');
      expect(lines[0]).toContain('tags');
      expect(lines[1]).toContain('Rohan Gupta');
    });

    it('produces JSON with nested arrays preserved', async () => {
      mockDb.lead.findMany.mockResolvedValue([baseLead]);

      const result = await service.exportLeads('tenant-1', {
        ...basePayload,
        format: 'json',
      });

      const parsed = JSON.parse(result.body);
      expect(parsed[0].productInterests).toEqual(['wheelchair']);
      expect(parsed[0].tags).toEqual(['bulk_inquiry', 'exit_intent']);
    });

    it('scopes every export by tenantId', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);

      await service.exportLeads('tenant-42', basePayload);

      const call = mockDb.lead.findMany.mock.calls[0]![0] as {
        where: { tenantId: string };
      };
      expect(call.where.tenantId).toBe('tenant-42');
    });

    it('ids override filters + range when provided', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);

      await service.exportLeads('tenant-1', {
        ...basePayload,
        range: '7d',
        ids: ['id-1'],
        filters: { type: 'warm', reviewed: true },
      });

      const call = mockDb.lead.findMany.mock.calls[0]![0] as {
        where: Record<string, unknown>;
      };
      expect(call.where['id']).toEqual({ in: ['id-1'] });
      expect(call.where['type']).toBeUndefined();
      expect(call.where['reviewed']).toBeUndefined();
      expect(call.where['createdAt']).toBeUndefined();
    });

    it('filters reviewed + priority + minScore when passed', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);

      await service.exportLeads('tenant-1', {
        ...basePayload,
        filters: { priority: 'urgent', minScore: 80, reviewed: false },
      });

      const call = mockDb.lead.findMany.mock.calls[0]![0] as {
        where: Record<string, unknown>;
      };
      expect(call.where['priority']).toBe('urgent');
      expect(call.where['score']).toEqual({ gte: 80 });
      expect(call.where['reviewed']).toBe(false);
    });

    it('omits scoreBreakdown column when include.scoreBreakdown is false', async () => {
      mockDb.lead.findMany.mockResolvedValue([baseLead]);

      const result = await service.exportLeads('tenant-1', basePayload);

      expect(result.body.split('\n')[0]).not.toContain('scoreBreakdown');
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
      mockDb.knowledgeHit.groupBy.mockResolvedValue([]);

      const result = await service.getKnowledgeDocuments('tenant-1');

      expect(result).toHaveLength(1);
      expect(result[0]!.title).toBe('Test Product');
      expect(result[0]!.hits7d).toBe(0);
      expect(result[0]!.avgConfidence7d).toBeNull();
    });

    it('merges per-doc 7-day hit aggregates into list response', async () => {
      const mockDocs = [
        {
          id: 'doc-1',
          type: 'FAQ',
          title: 'Shipping FAQ',
          status: 'indexed',
          chunkCount: 2,
          sourceUrl: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: 'doc-2',
          type: 'POLICY',
          title: 'Returns Policy',
          status: 'indexed',
          chunkCount: 4,
          sourceUrl: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: 'doc-3',
          type: 'PRODUCT',
          title: 'Unused Product',
          status: 'indexed',
          chunkCount: 1,
          sourceUrl: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];
      mockDb.knowledgeDocument.findMany.mockResolvedValue(mockDocs);
      mockDb.knowledgeHit.groupBy.mockResolvedValue([
        { documentId: 'doc-1', _count: { _all: 12 }, _avg: { similarityScore: 0.82 } },
        { documentId: 'doc-2', _count: { _all: 4 }, _avg: { similarityScore: 0.61 } },
      ]);

      const result = await service.getKnowledgeDocuments('tenant-1');

      expect(result).toHaveLength(3);
      expect(result[0]).toMatchObject({ id: 'doc-1', hits7d: 12, avgConfidence7d: 0.82 });
      expect(result[1]).toMatchObject({ id: 'doc-2', hits7d: 4, avgConfidence7d: 0.61 });
      // Doc with no hits gets 0 / null, never missing from the list.
      expect(result[2]).toMatchObject({ id: 'doc-3', hits7d: 0, avgConfidence7d: null });
    });

    it('scopes hit aggregation to the 7-day window and the requested tenant', async () => {
      mockDb.knowledgeDocument.findMany.mockResolvedValue([]);
      mockDb.knowledgeHit.groupBy.mockResolvedValue([]);

      await service.getKnowledgeDocuments('tenant-42');

      expect(mockDb.knowledgeHit.groupBy).toHaveBeenCalledTimes(1);
      const call = mockDb.knowledgeHit.groupBy.mock.calls[0]![0];
      expect(call.where.tenantId).toBe('tenant-42');
      expect(call.where.retrievedAt.gte).toBeInstanceOf(Date);
      const windowMs = Date.now() - (call.where.retrievedAt.gte as Date).getTime();
      // 7 days ± a few seconds of jitter
      expect(windowMs).toBeGreaterThan(7 * 24 * 60 * 60 * 1000 - 10_000);
      expect(windowMs).toBeLessThan(7 * 24 * 60 * 60 * 1000 + 10_000);
    });

    it('scopes document list and hit aggregation by the same tenantId (isolation)', async () => {
      mockDb.knowledgeDocument.findMany.mockResolvedValue([]);
      mockDb.knowledgeHit.groupBy.mockResolvedValue([]);

      await service.getKnowledgeDocuments('tenant-alpha');

      // Both queries filter by tenant-alpha; neither leaks across tenants.
      expect(mockDb.knowledgeDocument.findMany.mock.calls[0]![0].where.tenantId).toBe(
        'tenant-alpha',
      );
      expect(mockDb.knowledgeHit.groupBy.mock.calls[0]![0].where.tenantId).toBe(
        'tenant-alpha',
      );
    });
  });

  describe('getKnowledgeSummary', () => {
    it('aggregates byStatus counts, total chunks, recentlyIndexed, and lastIndexedAt', async () => {
      const lastIndexedDate = new Date('2026-04-22T09:00:00Z');
      mockDb.knowledgeDocument.groupBy.mockResolvedValue([
        { status: 'indexed', _count: { _all: 14 } },
        { status: 'pending', _count: { _all: 3 } },
        { status: 'processing', _count: { _all: 1 } },
        { status: 'failed', _count: { _all: 2 } },
      ]);
      mockDb.knowledgeDocument.aggregate.mockResolvedValue({ _sum: { chunkCount: 231 } });
      mockDb.knowledgeDocument.count.mockResolvedValue(5);
      mockDb.knowledgeDocument.findFirst.mockResolvedValue({ updatedAt: lastIndexedDate });

      const result = await service.getKnowledgeSummary('tenant-1');

      expect(result).toEqual({
        totalDocuments: 20,
        byStatus: { pending: 3, processing: 1, indexed: 14, failed: 2 },
        totalChunks: 231,
        recentlyIndexed: 5,
        lastIndexedAt: lastIndexedDate.toISOString(),
      });
    });

    it('returns zeros and null for an empty tenant', async () => {
      mockDb.knowledgeDocument.groupBy.mockResolvedValue([]);
      mockDb.knowledgeDocument.aggregate.mockResolvedValue({ _sum: { chunkCount: null } });
      mockDb.knowledgeDocument.count.mockResolvedValue(0);
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(null);

      const result = await service.getKnowledgeSummary('tenant-empty');

      expect(result).toEqual({
        totalDocuments: 0,
        byStatus: { pending: 0, processing: 0, indexed: 0, failed: 0 },
        totalChunks: 0,
        recentlyIndexed: 0,
        lastIndexedAt: null,
      });
    });

    it('scopes every underlying query by tenantId', async () => {
      mockDb.knowledgeDocument.groupBy.mockResolvedValue([]);
      mockDb.knowledgeDocument.aggregate.mockResolvedValue({ _sum: { chunkCount: 0 } });
      mockDb.knowledgeDocument.count.mockResolvedValue(0);
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(null);

      await service.getKnowledgeSummary('tenant-a');

      expect(mockDb.knowledgeDocument.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tenantId: 'tenant-a' } }),
      );
      expect(mockDb.knowledgeDocument.aggregate).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tenantId: 'tenant-a' } }),
      );
      const countArg = mockDb.knowledgeDocument.count.mock.calls[0]![0] as {
        where: { tenantId: string };
      };
      expect(countArg.where.tenantId).toBe('tenant-a');
      const firstArg = mockDb.knowledgeDocument.findFirst.mock.calls[0]![0] as {
        where: { tenantId: string };
      };
      expect(firstArg.where.tenantId).toBe('tenant-a');
    });

    it('uses a 24h window (status=indexed, updatedAt >= now-24h) for recentlyIndexed', async () => {
      mockDb.knowledgeDocument.groupBy.mockResolvedValue([]);
      mockDb.knowledgeDocument.aggregate.mockResolvedValue({ _sum: { chunkCount: 0 } });
      mockDb.knowledgeDocument.count.mockResolvedValue(0);
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(null);

      const before = Date.now();
      await service.getKnowledgeSummary('tenant-1');
      const after = Date.now();

      const countCall = mockDb.knowledgeDocument.count.mock.calls[0]![0] as {
        where: {
          tenantId: string;
          status: string;
          updatedAt: { gte: Date };
        };
      };
      expect(countCall.where.status).toBe('indexed');
      const gte = countCall.where.updatedAt.gte.getTime();
      // The cutoff must lie between (before - 24h) and (after - 24h).
      expect(gte).toBeGreaterThanOrEqual(before - 24 * 60 * 60 * 1000);
      expect(gte).toBeLessThanOrEqual(after - 24 * 60 * 60 * 1000);
    });

    it('totalDocuments is the sum of all status counts (not just known statuses)', async () => {
      // groupBy may include an unexpected status string; totalDocuments must
      // still reflect all rows, even if byStatus only tracks the four we know.
      mockDb.knowledgeDocument.groupBy.mockResolvedValue([
        { status: 'indexed', _count: { _all: 5 } },
        { status: 'mystery_state', _count: { _all: 2 } },
      ]);
      mockDb.knowledgeDocument.aggregate.mockResolvedValue({ _sum: { chunkCount: 42 } });
      mockDb.knowledgeDocument.count.mockResolvedValue(0);
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(null);

      const result = await service.getKnowledgeSummary('tenant-1');

      expect(result.totalDocuments).toBe(7);
      expect(result.byStatus).toEqual({ pending: 0, processing: 0, indexed: 5, failed: 0 });
    });

    it('lastIndexedAt is null when no indexed docs exist', async () => {
      mockDb.knowledgeDocument.groupBy.mockResolvedValue([
        { status: 'pending', _count: { _all: 3 } },
      ]);
      mockDb.knowledgeDocument.aggregate.mockResolvedValue({ _sum: { chunkCount: 0 } });
      mockDb.knowledgeDocument.count.mockResolvedValue(0);
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(null);

      const result = await service.getKnowledgeSummary('tenant-1');

      expect(result.lastIndexedAt).toBeNull();
      // Even with pending docs, no indexed-at to surface.
      expect(result.byStatus.pending).toBe(3);
    });
  });

  describe('addKnowledgeDocument', () => {
    it('forwards to KnowledgeService.ingest with tenant and input', async () => {
      const created = {
        id: 'doc-new',
        tenantId: 'tenant-1',
        title: 'FAQ entry',
        content: 'Question and answer',
        type: 'FAQ',
        status: 'indexed',
      };
      mockIngest.mockResolvedValue(created);

      const input = {
        title: 'FAQ entry',
        content: 'Question and answer',
        type: 'FAQ' as const,
        metadata: {},
      };
      const result = await service.addKnowledgeDocument('tenant-1', input);

      expect(mockIngest).toHaveBeenCalledWith('tenant-1', input);
      expect(result).toEqual(created);
    });
  });

  describe('deleteKnowledgeDocument', () => {
    it('deletes when document exists for tenant', async () => {
      mockDb.knowledgeDocument.findFirst.mockResolvedValue({ id: 'doc-1' });
      mockDeleteDocument.mockResolvedValue(undefined);

      await service.deleteKnowledgeDocument('tenant-1', 'doc-1');

      expect(mockDb.knowledgeDocument.findFirst).toHaveBeenCalledWith({
        where: { id: 'doc-1', tenantId: 'tenant-1' },
        select: { id: true },
      });
      expect(mockDeleteDocument).toHaveBeenCalledWith('tenant-1', 'doc-1');
    });

    it('throws 404 AppError when document is missing', async () => {
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(null);

      await expect(
        service.deleteKnowledgeDocument('tenant-1', 'missing'),
      ).rejects.toMatchObject({ statusCode: 404, code: 'DOCUMENT_NOT_FOUND' });
      expect(mockDeleteDocument).not.toHaveBeenCalled();
    });

    it('scopes findFirst to tenant (cross-tenant delete blocked)', async () => {
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(null);

      await expect(
        service.deleteKnowledgeDocument('tenant-2', 'doc-belongs-to-tenant-1'),
      ).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe('getIntegrationStatus', () => {
    it('should return integration status with productCount', async () => {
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
      mockDb.product.count.mockResolvedValue(137);

      const result = await service.getIntegrationStatus('tenant-1');

      expect(result.platform).toBe('WOOCOMMERCE');
      expect(result.woocommerce.connected).toBe(true);
      expect(result.woocommerce.siteUrl).toBe('https://shop.example.com');
      expect(result.productCount).toBe(137);
      expect(mockDb.product.count).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1' } });
    });

    it('should show disconnected when no keys', async () => {
      mockDb.tenant.findUnique.mockResolvedValue({
        id: 'tenant-1',
        platform: 'CUSTOM',
        siteUrl: null,
        config: {},
      });
      mockDb.product.count.mockResolvedValue(0);

      const result = await service.getIntegrationStatus('tenant-1');

      expect(result.woocommerce.connected).toBe(false);
      expect(result.productCount).toBe(0);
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

  describe('getKnowledgeDocumentWithChunks', () => {
    const baseDoc = {
      id: 'doc-1',
      type: 'POLICY',
      title: 'Shipping Policy',
      content: 'Chunk one content. Chunk two content. Chunk three content.',
      sourceId: null,
      sourceUrl: null,
      status: 'indexed',
      chunkCount: 3,
      metadata: {},
      createdAt: new Date('2026-04-10T10:00:00Z'),
      updatedAt: new Date('2026-04-10T10:00:00Z'),
    };

    it('returns doc + chunks sorted by chunkIndex asc with offsets, no embedding', async () => {
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(baseDoc);
      mockDb.knowledgeChunk.findMany.mockResolvedValue([
        {
          id: 'c-2',
          content: 'Chunk two content.',
          metadata: { chunkIndex: 1 },
          createdAt: new Date(),
        },
        {
          id: 'c-0',
          content: 'Chunk one content.',
          metadata: { chunkIndex: 0 },
          createdAt: new Date(),
        },
        {
          id: 'c-1',
          content: 'Chunk three content.',
          metadata: { chunkIndex: 2 },
          createdAt: new Date(),
        },
      ]);

      const result = await service.getKnowledgeDocumentWithChunks('tenant-1', 'doc-1');

      expect(result.document.id).toBe('doc-1');
      expect(result.chunks).toHaveLength(3);
      expect(result.chunks.map((c) => c.chunkIndex)).toEqual([0, 1, 2]);
      expect(result.chunks[0]!.startOffset).toBe(0);
      expect(result.chunks[0]!.endOffset).toBe('Chunk one content.'.length);
      expect(typeof result.chunks[1]!.startOffset).toBe('number');
      expect(typeof result.chunks[2]!.endOffset).toBe('number');
      for (const chunk of result.chunks) {
        expect(chunk).not.toHaveProperty('embedding');
      }
      expect(mockDb.knowledgeChunk.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { documentId: 'doc-1', tenantId: 'tenant-1' },
          select: expect.objectContaining({
            id: true,
            content: true,
            metadata: true,
            createdAt: true,
          }),
        }),
      );
      const selectArg = (mockDb.knowledgeChunk.findMany.mock.calls[0]![0] as {
        select: Record<string, unknown>;
      }).select;
      expect(selectArg).not.toHaveProperty('embedding');
    });

    it('maps chunks to correct offsets even when chunker whitespace-normalizes (multi-chunk)', async () => {
      // Simulates the real chunker behavior: it splits on /\s+/ and rejoins with
      // single spaces, so chunks are NOT exact substrings of docs that contain
      // newlines, tabs, or multiple spaces. Token-alignment must still recover
      // the original character offsets.
      const rawContent = 'Alpha   beta\n\ngamma\tdelta epsilon zeta.';
      mockDb.knowledgeDocument.findFirst.mockResolvedValue({
        ...baseDoc,
        content: rawContent,
      });
      mockDb.knowledgeChunk.findMany.mockResolvedValue([
        {
          id: 'c-0',
          content: 'Alpha beta gamma',
          metadata: { chunkIndex: 0 },
          createdAt: new Date(),
        },
        {
          id: 'c-1',
          content: 'gamma delta epsilon zeta.',
          metadata: { chunkIndex: 1 },
          createdAt: new Date(),
        },
      ]);

      const result = await service.getKnowledgeDocumentWithChunks('tenant-1', 'doc-1');

      expect(result.chunks[0]!.startOffset).toBe(0);
      expect(result.chunks[0]!.endOffset).toBe(rawContent.indexOf('gamma') + 'gamma'.length);
      expect(result.chunks[1]!.startOffset).toBe(rawContent.indexOf('gamma'));
      expect(result.chunks[1]!.endOffset).toBe(rawContent.length);
    });

    it('falls back to null offsets when chunk content is not a substring of document.content', async () => {
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(baseDoc);
      mockDb.knowledgeChunk.findMany.mockResolvedValue([
        {
          id: 'c-0',
          content: 'Chunk one content.',
          metadata: { chunkIndex: 0 },
          createdAt: new Date(),
        },
        {
          id: 'c-ghost',
          content: 'TEXT THAT IS NOT IN THE DOCUMENT AT ALL',
          metadata: { chunkIndex: 1 },
          createdAt: new Date(),
        },
      ]);

      const result = await service.getKnowledgeDocumentWithChunks('tenant-1', 'doc-1');

      expect(result.chunks[0]!.startOffset).toBe(0);
      expect(result.chunks[1]!.startOffset).toBeNull();
      expect(result.chunks[1]!.endOffset).toBeNull();
    });

    it('throws 404 AppError when document is missing', async () => {
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(null);

      await expect(
        service.getKnowledgeDocumentWithChunks('tenant-1', 'missing'),
      ).rejects.toMatchObject({ statusCode: 404, code: 'DOCUMENT_NOT_FOUND' });
    });

    it('does not leak cross-tenant documents (findFirst is tenant-scoped)', async () => {
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(null);

      await expect(
        service.getKnowledgeDocumentWithChunks('tenant-a', 'doc-belongs-to-tenant-b'),
      ).rejects.toMatchObject({ statusCode: 404 });
      expect(mockDb.knowledgeDocument.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'doc-belongs-to-tenant-b', tenantId: 'tenant-a' },
        }),
      );
    });
  });

  describe('getLeads', () => {
    beforeEach(() => {
      // 11 counts per call: total(filtered), totalAll, actionable, reviewPending,
      // deadWebhooks, warm, contact, customer, b2b, rejected + the main findMany total
      // (the findMany+count sequence starts with findMany, then count returns total).
      // Our service issues: findMany + 10 counts, all via Promise.all.
      mockDb.lead.count.mockReset();
      mockDb.lead.findMany.mockReset();
    });

    it('returns paginated leads with counts object', async () => {
      mockDb.lead.findMany.mockResolvedValue([
        { id: 'lead-1', type: 'contact', score: 55, reviewed: false },
      ]);
      // order matches the Promise.all in admin.service.getLeads:
      // total, totalAll, actionable, reviewPending, deadWebhooks,
      // warm, contact, customer, b2b, rejected
      mockDb.lead.count
        .mockResolvedValueOnce(1)   // total (filtered)
        .mockResolvedValueOnce(42)  // totalAll
        .mockResolvedValueOnce(18)  // actionable
        .mockResolvedValueOnce(7)   // reviewPending
        .mockResolvedValueOnce(2)   // deadWebhooks
        .mockResolvedValueOnce(20)  // warm
        .mockResolvedValueOnce(15)  // contact
        .mockResolvedValueOnce(5)   // customer
        .mockResolvedValueOnce(2)   // b2b
        .mockResolvedValueOnce(0);  // rejected

      const result = await service.getLeads('tenant-1', { page: 1, limit: 20 });

      expect(result.total).toBe(1);
      expect(result.leads).toHaveLength(1);
      expect(result.counts).toEqual({
        total: 42,
        actionable: 18,
        reviewPending: 7,
        deadWebhooks: 2,
        byType: { warm: 20, contact: 15, customer: 5, b2b: 2, rejected: 0 },
      });
    });

    it('applies type, minScore, and reviewed filters to the where clause', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);
      mockDb.lead.count.mockResolvedValue(0);

      await service.getLeads('tenant-1', {
        type: 'contact',
        minScore: 40,
        reviewed: false,
      });

      const call = mockDb.lead.findMany.mock.calls[0]![0] as {
        where: Record<string, unknown>;
      };
      expect(call.where['tenantId']).toBe('tenant-1');
      expect(call.where['type']).toBe('contact');
      expect(call.where['score']).toEqual({ gte: 40 });
      expect(call.where['reviewed']).toBe(false);
    });

    it('applies webhookStatus filter', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);
      mockDb.lead.count.mockResolvedValue(0);

      await service.getLeads('tenant-1', { webhookStatus: 'dead' });

      const call = mockDb.lead.findMany.mock.calls[0]![0] as {
        where: Record<string, unknown>;
      };
      expect(call.where['webhookStatus']).toBe('dead');
    });

    it('widens search to email/name/organization/phone', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);
      mockDb.lead.count.mockResolvedValue(0);

      await service.getLeads('tenant-1', { search: 'acme' });

      const call = mockDb.lead.findMany.mock.calls[0]![0] as {
        where: { OR?: unknown[] };
      };
      expect(call.where.OR).toEqual([
        { email: { contains: 'acme', mode: 'insensitive' } },
        { name: { contains: 'acme', mode: 'insensitive' } },
        { organization: { contains: 'acme', mode: 'insensitive' } },
        { phone: { contains: 'acme' } },
      ]);
    });

    it('uses pagination offset = (page-1)*limit', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);
      mockDb.lead.count.mockResolvedValue(0);

      await service.getLeads('tenant-1', { page: 3, limit: 10 });

      const call = mockDb.lead.findMany.mock.calls[0]![0] as {
        skip: number;
        take: number;
      };
      expect(call.skip).toBe(20);
      expect(call.take).toBe(10);
    });

    it('defaults orderBy to [score desc, createdAt desc] (score-ranked triage)', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);
      mockDb.lead.count.mockResolvedValue(0);

      await service.getLeads('tenant-1', {});

      const call = mockDb.lead.findMany.mock.calls[0]![0] as {
        orderBy: Array<Record<string, string>>;
      };
      expect(call.orderBy).toEqual([{ score: 'desc' }, { createdAt: 'desc' }]);
    });

    it('switches orderBy to createdAt desc only when sort=recent', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);
      mockDb.lead.count.mockResolvedValue(0);

      await service.getLeads('tenant-1', { sort: 'recent' });

      const call = mockDb.lead.findMany.mock.calls[0]![0] as {
        orderBy: Array<Record<string, string>>;
      };
      expect(call.orderBy).toEqual([{ createdAt: 'desc' }]);
    });

    it('sortBy + sortOrder win over legacy sort when both present', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);
      mockDb.lead.count.mockResolvedValue(0);

      await service.getLeads('tenant-1', {
        sort: 'recent',
        sortBy: 'name',
        sortOrder: 'asc',
      });

      const call = mockDb.lead.findMany.mock.calls[0]![0] as {
        orderBy: Array<Record<string, string>>;
      };
      expect(call.orderBy).toEqual([{ name: 'asc' }]);
    });

    it('sortBy without sortOrder defaults to desc', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);
      mockDb.lead.count.mockResolvedValue(0);

      await service.getLeads('tenant-1', { sortBy: 'createdAt' });

      const call = mockDb.lead.findMany.mock.calls[0]![0] as {
        orderBy: Array<Record<string, string>>;
      };
      expect(call.orderBy).toEqual([{ createdAt: 'desc' }]);
    });
  });

  describe('retryLeadWebhook', () => {
    const leadRow = {
      id: 'lead-1',
      tenantId: 'tenant-1',
      conversationId: 'conv-9',
      name: 'Jane',
      email: 'jane@example.com',
      phone: null,
      organization: null,
      interestedProduct: null,
      type: 'contact',
      priority: 'normal',
      tags: [],
      productInterests: [],
      visitorId: 'v-1',
      score: 45,
      scoreBreakdown: { email: 15 },
      webhookStatus: 'dead',
      webhookRetryCount: 3,
    };

    beforeEach(() => {
      mockEnqueueWebhook.mockClear();
      mockDb.lead.findUnique.mockReset();
      mockDb.lead.findFirst.mockReset();
      mockDb.tenant.findUnique.mockReset();
      mockDb.leadAuditLog.create.mockReset().mockResolvedValue({});
    });

    it('enqueues webhook with canonical payload and writes audit log', async () => {
      mockDb.lead.findFirst.mockResolvedValue(leadRow);
      mockDb.tenant.findUnique.mockResolvedValue({
        id: 'tenant-1',
        config: { webhookUrl: 'https://hooks.example.com/leads' },
      });
      mockDb.lead.findUnique.mockResolvedValue({ ...leadRow, webhookStatus: 'queued' });

      const result = await service.retryLeadWebhook('tenant-1', 'lead-1', 'user-7');

      expect(mockEnqueueWebhook).toHaveBeenCalledWith(
        expect.objectContaining({
          leadId: 'lead-1',
          webhookUrl: 'https://hooks.example.com/leads',
          lead: expect.objectContaining({
            id: 'lead-1',
            email: 'jane@example.com',
            score: 45,
          }),
        }),
      );
      expect(mockDb.leadAuditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: 'webhook_retry',
            payload: expect.objectContaining({
              userId: 'user-7',
              previousStatus: 'dead',
              previousRetryCount: 3,
            }),
          }),
        }),
      );
      expect(result.webhookStatus).toBe('queued');
    });

    it('returns 404 when lead is not found', async () => {
      mockDb.lead.findFirst.mockResolvedValue(null);

      await expect(
        service.retryLeadWebhook('tenant-1', 'missing', 'user-7'),
      ).rejects.toMatchObject({ statusCode: 404, code: 'LEAD_NOT_FOUND' });
      expect(mockEnqueueWebhook).not.toHaveBeenCalled();
    });

    it('blocks cross-tenant retries', async () => {
      mockDb.lead.findFirst.mockResolvedValue(null);

      await expect(
        service.retryLeadWebhook('tenant-2', 'lead-belongs-to-tenant-1', 'user-7'),
      ).rejects.toMatchObject({ statusCode: 404 });
      expect(mockDb.lead.findFirst).toHaveBeenCalledWith({
        where: { id: 'lead-belongs-to-tenant-1', tenantId: 'tenant-2' },
      });
    });

    it('returns 400 when tenant has no webhookUrl configured', async () => {
      mockDb.lead.findFirst.mockResolvedValue(leadRow);
      mockDb.tenant.findUnique.mockResolvedValue({ id: 'tenant-1', config: {} });

      await expect(
        service.retryLeadWebhook('tenant-1', 'lead-1', 'user-7'),
      ).rejects.toMatchObject({ statusCode: 400, code: 'WEBHOOK_NOT_CONFIGURED' });
      expect(mockEnqueueWebhook).not.toHaveBeenCalled();
    });

    it('still succeeds even if audit log write throws', async () => {
      mockDb.lead.findFirst.mockResolvedValue(leadRow);
      mockDb.tenant.findUnique.mockResolvedValue({
        id: 'tenant-1',
        config: { webhookUrl: 'https://hooks.example.com/leads' },
      });
      mockDb.lead.findUnique.mockResolvedValue({ ...leadRow, webhookStatus: 'queued' });
      mockDb.leadAuditLog.create.mockRejectedValueOnce(new Error('audit fail'));

      await expect(
        service.retryLeadWebhook('tenant-1', 'lead-1', 'user-7'),
      ).resolves.toBeTruthy();
      expect(mockEnqueueWebhook).toHaveBeenCalled();
    });
  });

  describe('updateKnowledgeDocument', () => {
    const existingDoc = {
      id: 'doc-1',
      tenantId: 'tenant-1',
      type: 'POLICY',
      title: 'Old Title',
      content: 'Old content body.',
      sourceId: null,
      sourceUrl: null,
      status: 'indexed',
      chunkCount: 2,
      metadata: { source: 'manual' },
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it('calls reingest when content changes (keeps doc id stable)', async () => {
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(existingDoc);
      mockReingest.mockResolvedValue({
        ...existingDoc,
        content: 'Brand new content.',
        chunkCount: 1,
      });

      const result = await service.updateKnowledgeDocument('tenant-1', 'doc-1', {
        content: 'Brand new content.',
      });

      expect(mockReingest).toHaveBeenCalledWith(
        'tenant-1',
        'doc-1',
        expect.objectContaining({
          title: 'Old Title',
          content: 'Brand new content.',
          type: 'POLICY',
          metadata: expect.objectContaining({ source: 'manual' }),
        }),
      );
      expect(mockUpdateDocumentMetadata).not.toHaveBeenCalled();
      expect(result.id).toBe('doc-1');
    });

    it('calls updateDocumentMetadata (no re-chunk) when only title changes', async () => {
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(existingDoc);
      mockUpdateDocumentMetadata.mockResolvedValue({ ...existingDoc, title: 'New Title' });

      await service.updateKnowledgeDocument('tenant-1', 'doc-1', { title: 'New Title' });

      expect(mockUpdateDocumentMetadata).toHaveBeenCalledWith('tenant-1', 'doc-1', {
        title: 'New Title',
      });
      expect(mockReingest).not.toHaveBeenCalled();
    });

    it('skips re-chunk when content is provided but unchanged', async () => {
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(existingDoc);
      mockUpdateDocumentMetadata.mockResolvedValue(existingDoc);

      await service.updateKnowledgeDocument('tenant-1', 'doc-1', {
        content: existingDoc.content,
        title: 'Tiny title edit',
      });

      expect(mockReingest).not.toHaveBeenCalled();
      expect(mockUpdateDocumentMetadata).toHaveBeenCalled();
    });

    it('throws 404 when document is missing or cross-tenant', async () => {
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(null);

      await expect(
        service.updateKnowledgeDocument('tenant-1', 'missing', { title: 'x' }),
      ).rejects.toMatchObject({ statusCode: 404, code: 'DOCUMENT_NOT_FOUND' });
      expect(mockReingest).not.toHaveBeenCalled();
      expect(mockUpdateDocumentMetadata).not.toHaveBeenCalled();
    });
  });

  // The reference "now" is pinned so the hour bucket boundaries are
  // deterministic across test runs. 2026-04-22T15:42:31Z → anchor hour is
  // 15:00:00Z. Window of 24h spans [14:00 yesterday, 15:00 today] (exclusive
  // of "current" incomplete hour is a product choice — we include it so
  // fresh events show up immediately).
  describe('getWebhookDeliveries', () => {
    const NOW = new Date('2026-04-22T15:42:31Z');

    beforeEach(() => {
      mockDb.lead.findMany.mockReset();
    });

    it('returns 24 contiguous hourly buckets with totals for a quiet tenant', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);

      const result = await service.getWebhookDeliveries('tenant-1', 24, NOW);

      expect(result.bucketSize).toBe('hour');
      expect(result.windowHours).toBe(24);
      expect(result.buckets).toHaveLength(24);
      expect(result.totals).toEqual({ delivered: 0, failed: 0, dead: 0, queued: 0 });

      // Every bucket pre-seeded with zeros.
      for (const bucket of result.buckets) {
        expect(bucket).toEqual({
          hourStart: bucket.hourStart,
          delivered: 0,
          failed: 0,
          dead: 0,
          queued: 0,
        });
      }

      // Hour starts march by one hour increments.
      const firstHour = new Date(result.buckets[0]!.hourStart).getTime();
      const lastHour = new Date(result.buckets[23]!.hourStart).getTime();
      expect(lastHour - firstHour).toBe(23 * 60 * 60 * 1000);
      expect(new Date(result.buckets[23]!.hourStart).toISOString()).toBe(
        '2026-04-22T15:00:00.000Z',
      );
    });

    it('groups rows into the correct hour bucket and splits by status', async () => {
      mockDb.lead.findMany.mockResolvedValue([
        // 15:30Z — current hour (bucket index 23).
        { webhookStatus: 'delivered', webhookLastAttemptAt: new Date('2026-04-22T15:30:00Z') },
        { webhookStatus: 'delivered', webhookLastAttemptAt: new Date('2026-04-22T15:32:00Z') },
        { webhookStatus: 'failed_retrying', webhookLastAttemptAt: new Date('2026-04-22T15:33:00Z') },
        // 12:00Z — bucket index 20.
        { webhookStatus: 'dead', webhookLastAttemptAt: new Date('2026-04-22T12:10:00Z') },
        { webhookStatus: 'queued', webhookLastAttemptAt: new Date('2026-04-22T12:45:00Z') },
        // 14:00Z yesterday — bucket index 0 (oldest in the window).
        { webhookStatus: 'delivered', webhookLastAttemptAt: new Date('2026-04-21T16:05:00Z') },
      ]);

      const result = await service.getWebhookDeliveries('tenant-1', 24, NOW);

      // 15:00Z bucket (today, current hour).
      expect(result.buckets[23]).toMatchObject({
        hourStart: '2026-04-22T15:00:00.000Z',
        delivered: 2,
        failed: 1,
        dead: 0,
        queued: 0,
      });
      // 12:00Z bucket.
      expect(result.buckets[20]).toMatchObject({
        hourStart: '2026-04-22T12:00:00.000Z',
        dead: 1,
        queued: 1,
      });
      // 16:00Z yesterday — oldest bucket in the window.
      expect(result.buckets[0]).toMatchObject({
        hourStart: '2026-04-21T16:00:00.000Z',
        delivered: 1,
      });

      expect(result.totals).toEqual({
        delivered: 3,
        failed: 1,
        dead: 1,
        queued: 1,
      });
    });

    it('excludes rows outside the window and rows without webhookLastAttemptAt', async () => {
      // Two rows would be excluded at the DB layer in production (the `gte`
      // filter on webhookLastAttemptAt) but we also defend against a row
      // returning null from a race with a delete.
      mockDb.lead.findMany.mockResolvedValue([
        { webhookStatus: 'delivered', webhookLastAttemptAt: null },
        { webhookStatus: 'delivered', webhookLastAttemptAt: new Date('2026-04-22T14:15:00Z') },
      ]);

      const result = await service.getWebhookDeliveries('tenant-1', 24, NOW);

      expect(result.totals.delivered).toBe(1);
    });

    it('ignores "none" and unknown statuses (they do not contribute to any bucket)', async () => {
      mockDb.lead.findMany.mockResolvedValue([
        { webhookStatus: 'none', webhookLastAttemptAt: new Date('2026-04-22T10:00:00Z') },
        { webhookStatus: 'wat', webhookLastAttemptAt: new Date('2026-04-22T10:00:00Z') },
      ]);

      const result = await service.getWebhookDeliveries('tenant-1', 24, NOW);

      expect(result.totals).toEqual({ delivered: 0, failed: 0, dead: 0, queued: 0 });
    });

    it('scopes the lead query by tenantId and by a cutoff aligned to the oldest bucket boundary', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);

      await service.getWebhookDeliveries('tenant-z', 24, NOW);

      const call = mockDb.lead.findMany.mock.calls[0]![0] as {
        where: { tenantId: string; webhookLastAttemptAt: { gte: Date } };
      };
      expect(call.where.tenantId).toBe('tenant-z');
      // NOW = 15:42:31Z → anchor hour = 15:00Z → oldest bucket (24h window)
      // is 2026-04-21T16:00:00Z. DB cutoff aligns with that boundary so no
      // row survives the filter without a matching bucket.
      expect(call.where.webhookLastAttemptAt.gte.toISOString()).toBe(
        '2026-04-21T16:00:00.000Z',
      );
    });

    it('clamps the hours parameter to [1, 168]', async () => {
      mockDb.lead.findMany.mockResolvedValue([]);

      const tiny = await service.getWebhookDeliveries('tenant-1', 0, NOW);
      expect(tiny.windowHours).toBe(1);
      expect(tiny.buckets).toHaveLength(1);

      const huge = await service.getWebhookDeliveries('tenant-1', 999, NOW);
      expect(huge.windowHours).toBe(168);
      expect(huge.buckets).toHaveLength(168);
    });

    it('includes a row at the oldest bucket boundary but excludes a row 1 minute earlier', async () => {
      // The DB cutoff aligns with the oldest bucket's hourStart. The service
      // defends against future DB drift by also dropping rows that don't map
      // to any bucket — the out-of-range row here exercises that path.
      mockDb.lead.findMany.mockResolvedValue([
        {
          webhookStatus: 'delivered',
          // Oldest bucket hourStart = anchor(15:00Z) - 23h = 2026-04-21T16:00:00Z.
          webhookLastAttemptAt: new Date('2026-04-21T16:00:00Z'),
        },
        {
          webhookStatus: 'delivered',
          webhookLastAttemptAt: new Date('2026-04-21T15:59:00Z'),
        },
      ]);

      const result = await service.getWebhookDeliveries('tenant-1', 24, NOW);

      // Only the on-boundary row lands in a bucket; the 15:59Z row has no
      // matching hour and is silently dropped.
      expect(result.totals.delivered).toBe(1);
    });
  });
});
