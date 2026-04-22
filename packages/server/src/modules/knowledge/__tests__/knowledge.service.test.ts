import { describe, it, expect, vi, beforeEach } from 'vitest';
import { KnowledgeService } from '../knowledge.service.js';

const mockEmbed = vi.fn();
const mockEmbedBatch = vi.fn();
const mockUpsert = vi.fn();
const mockBatchUpsert = vi.fn();
const mockSearch = vi.fn();
const mockDeleteByDocument = vi.fn();

const mockCreate = vi.fn();
const mockUpdate = vi.fn();
const mockFindFirst = vi.fn();
const mockFindMany = vi.fn();
const mockDelete = vi.fn();
const mockHitCreateMany = vi.fn();

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    EMBEDDING_PROVIDER: 'openai' as const,
    OPENAI_API_KEY: 'test-key',
    EMBEDDING_MODEL: 'text-embedding-3-small',
  }),
}));

vi.mock('../../../lib/embedding/index.js', () => ({
  createEmbeddingProvider: () => ({
    embed: mockEmbed,
    embedBatch: mockEmbedBatch,
  }),
}));

vi.mock('../../../lib/index.js', () => ({
  createEmbeddingProvider: () => ({
    embed: mockEmbed,
    embedBatch: mockEmbedBatch,
  }),
  createVectorStore: () => ({
    upsert: mockUpsert,
    batchUpsert: mockBatchUpsert,
    search: mockSearch,
    deleteByDocument: mockDeleteByDocument,
  }),
  chunkText: (text: string) => {
    const words = text.split(/\s+/);
    if (words.length <= 500) return [text];
    const chunks: string[] = [];
    for (let i = 0; i < words.length; i += 500) {
      chunks.push(words.slice(i, i + 500).join(' '));
    }
    return chunks;
  },
}));

const mockAggregate = vi.fn().mockResolvedValue({ _sum: { fileSize: 0 } });
const mockTenantUsageUpsert = vi.fn().mockResolvedValue({});

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    knowledgeDocument: {
      create: mockCreate,
      update: mockUpdate,
      findFirst: mockFindFirst,
      findMany: mockFindMany,
      delete: mockDelete,
      aggregate: mockAggregate,
    },
    knowledgeHit: {
      createMany: mockHitCreateMany,
    },
    tenantUsage: {
      upsert: mockTenantUsageUpsert,
    },
  }),
}));

vi.mock('../../../config/redis.js', () => ({
  getRedis: () => ({
    hincrby: vi.fn().mockResolvedValue(1),
    expire: vi.fn().mockResolvedValue(1),
    hgetall: vi.fn().mockResolvedValue({}),
  }),
}));

// Wait for fire-and-forget hit recording to drain after `buildContext`
// returns. Two microtasks is enough because `recordHits` awaits exactly
// one Prisma call.
async function flushHitRecording(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

vi.mock('@chatforge/core', () => ({
  generateId: () => 'test-uuid',
}));

describe('KnowledgeService', () => {
  let service: KnowledgeService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new KnowledgeService();
  });

  describe('ingest', () => {
    it('creates document, chunks, embeds, and stores in vector store', async () => {
      const doc = {
        id: 'doc-1',
        tenantId: 'tenant-1',
        title: 'Test Product',
        content: 'This is a test product description',
        type: 'PRODUCT' as const,
        status: 'processing',
        metadata: {},
        chunkCount: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockCreate.mockResolvedValue(doc);
      mockEmbedBatch.mockResolvedValue([[0.1, 0.2, 0.3]]);
      mockBatchUpsert.mockResolvedValue(undefined);
      mockUpdate.mockResolvedValue({ ...doc, status: 'indexed', chunkCount: 1 });

      const result = await service.ingest('tenant-1', {
        title: 'Test Product',
        content: 'This is a test product description',
        type: 'PRODUCT',
        metadata: {},
      });

      expect(mockCreate).toHaveBeenCalledOnce();
      expect(mockEmbedBatch).toHaveBeenCalledWith(['This is a test product description']);
      expect(mockBatchUpsert).toHaveBeenCalledOnce();
      expect(mockBatchUpsert).toHaveBeenCalledWith([
        expect.objectContaining({
          documentId: 'doc-1',
          tenantId: 'tenant-1',
          content: 'This is a test product description',
          embedding: [0.1, 0.2, 0.3],
        }),
      ]);
      expect(mockUpdate).toHaveBeenCalledWith({
        where: { id: 'doc-1' },
        data: { status: 'indexed', chunkCount: 1 },
      });
      expect(result.status).toBe('indexed');
    });

    it('sets status to failed on embedding error', async () => {
      mockCreate.mockResolvedValue({ id: 'doc-1' });
      mockEmbedBatch.mockRejectedValue(new Error('Embedding failed'));
      mockUpdate.mockResolvedValue({ id: 'doc-1', status: 'failed' });

      await expect(
        service.ingest('tenant-1', {
          title: 'Test',
          content: 'Content',
          type: 'CUSTOM',
          metadata: {},
        }),
      ).rejects.toThrow('Embedding failed');

      expect(mockUpdate).toHaveBeenCalledWith({
        where: { id: 'doc-1' },
        data: { status: 'failed' },
      });
    });
  });

  describe('search', () => {
    it('embeds query and searches vector store', async () => {
      mockEmbed.mockResolvedValue([0.1, 0.2, 0.3]);
      mockSearch.mockResolvedValue([
        {
          id: 'chunk-1',
          documentId: 'doc-1',
          score: 0.95,
          content: 'Test content',
          metadata: { title: 'Test' },
        },
      ]);

      const results = await service.search('tenant-1', { query: 'test query', topK: 5 });

      expect(mockEmbed).toHaveBeenCalledWith('test query');
      expect(mockSearch).toHaveBeenCalledWith({
        embedding: [0.1, 0.2, 0.3],
        tenantId: 'tenant-1',
        topK: 5,
      });
      expect(results).toHaveLength(1);
      expect(results[0]!.score).toBe(0.95);
    });
  });

  describe('buildContext', () => {
    it('builds formatted context string with sources', async () => {
      mockEmbed.mockResolvedValue([0.1, 0.2, 0.3]);
      mockSearch.mockResolvedValue([
        {
          id: 'chunk-1',
          documentId: 'doc-1',
          score: 0.95,
          content: 'Product X costs $100',
          metadata: { title: 'Product X' },
        },
        {
          id: 'chunk-2',
          documentId: 'doc-2',
          score: 0.85,
          content: 'Free shipping on orders over $50',
          metadata: { title: 'Shipping Policy' },
        },
      ]);

      const { context, sources } = await service.buildContext('tenant-1', 'shipping costs');

      expect(context).toContain('Source: Product X');
      expect(context).toContain('Product X costs $100');
      expect(context).toContain('Source: Shipping Policy');
      expect(context).toContain('Free shipping on orders over $50');
      expect(sources).toHaveLength(2);
    });

    it('returns empty context when no results found', async () => {
      mockEmbed.mockResolvedValue([0.1, 0.2, 0.3]);
      mockSearch.mockResolvedValue([]);

      const { context, sources } = await service.buildContext('tenant-1', 'unknown query');

      expect(context).toBe('');
      expect(sources).toHaveLength(0);
    });
  });

  describe('KnowledgeHit instrumentation', () => {
    it('records one hit per source with tenantId, documentId, chunkId, and clamped score', async () => {
      mockEmbed.mockResolvedValue([0.1, 0.2, 0.3]);
      mockSearch.mockResolvedValue([
        {
          id: 'chunk-1',
          documentId: 'doc-1',
          score: 0.92,
          content: 'first',
          metadata: { title: 'One' },
        },
        {
          id: 'chunk-2',
          documentId: 'doc-2',
          score: 0.71,
          content: 'second',
          metadata: { title: 'Two' },
        },
      ]);
      mockHitCreateMany.mockResolvedValue({ count: 2 });

      await service.buildContext('tenant-1', 'user question', 5, {
        conversationId: 'conv-1',
        messageId: 'msg-1',
      });
      await flushHitRecording();

      expect(mockHitCreateMany).toHaveBeenCalledTimes(1);
      const arg = mockHitCreateMany.mock.calls[0]![0];
      expect(arg.data).toHaveLength(2);
      expect(arg.data[0]).toMatchObject({
        tenantId: 'tenant-1',
        documentId: 'doc-1',
        chunkId: 'chunk-1',
        conversationId: 'conv-1',
        messageId: 'msg-1',
        similarityScore: 0.92,
      });
      expect(arg.data[1]).toMatchObject({
        tenantId: 'tenant-1',
        documentId: 'doc-2',
        chunkId: 'chunk-2',
        similarityScore: 0.71,
      });
    });

    it('clamps out-of-range scores to [0, 1] (policy boost + floating-point drift)', async () => {
      mockEmbed.mockResolvedValue([0.1, 0.2, 0.3]);
      mockSearch.mockResolvedValue([
        // Post-boost score > 1.0 (simulates POLICY_BOOST pushing past 1.0)
        { id: 'c-hi', documentId: 'd-hi', score: 1.14, content: '', metadata: {} },
        // Negative score (floating-point edge case)
        { id: 'c-lo', documentId: 'd-lo', score: -0.02, content: '', metadata: {} },
        // In-range score passes through unchanged.
        { id: 'c-mid', documentId: 'd-mid', score: 0.55, content: '', metadata: {} },
      ]);
      mockHitCreateMany.mockResolvedValue({ count: 3 });

      // Use a query the POLICY_INTENT_REGEX does NOT match so the single-
      // search branch runs and preserves the mock's ordering. This test is
      // about clamp behavior, not merge behavior.
      await service.buildContext('tenant-1', 'tell me about widgets');
      await flushHitRecording();

      const rows = mockHitCreateMany.mock.calls[0]![0].data;
      expect(rows).toHaveLength(3);
      const byDoc = new Map(rows.map((r: { documentId: string; similarityScore: number }) => [r.documentId, r.similarityScore]));
      expect(byDoc.get('d-hi')).toBe(1);
      expect(byDoc.get('d-lo')).toBe(0);
      expect(byDoc.get('d-mid')).toBe(0.55);
    });

    it('accepts null conversation/message context (bootstrap + back-office retrieval)', async () => {
      mockEmbed.mockResolvedValue([0.1]);
      mockSearch.mockResolvedValue([
        { id: 'c1', documentId: 'd1', score: 0.9, content: '', metadata: {} },
      ]);
      mockHitCreateMany.mockResolvedValue({ count: 1 });

      await service.buildContext('tenant-1', 'bootstrap retrieval');
      await flushHitRecording();

      const row = mockHitCreateMany.mock.calls[0]![0].data[0];
      expect(row.conversationId).toBeNull();
      expect(row.messageId).toBeNull();
    });

    it('does NOT record hits when retrieval returns zero sources', async () => {
      mockEmbed.mockResolvedValue([0.1]);
      mockSearch.mockResolvedValue([]);

      await service.buildContext('tenant-1', 'nothing');
      await flushHitRecording();

      expect(mockHitCreateMany).not.toHaveBeenCalled();
    });

    it('buildContext still returns sources when hit recording throws (fire-and-forget)', async () => {
      mockEmbed.mockResolvedValue([0.1]);
      mockSearch.mockResolvedValue([
        { id: 'c1', documentId: 'd1', score: 0.8, content: 'body', metadata: { title: 'T' } },
      ]);
      mockHitCreateMany.mockRejectedValueOnce(new Error('db down'));

      // If fire-and-forget is ever broken, this will either reject or
      // dangle an unhandled rejection — both surface as test failures.
      const result = await service.buildContext('tenant-1', 'query');
      await flushHitRecording();

      expect(result.sources).toHaveLength(1);
      expect(result.context).toContain('body');
    });
  });

  describe('deleteDocument', () => {
    it('verifies tenant ownership before deleting', async () => {
      mockFindFirst.mockResolvedValue({ id: 'doc-1', tenantId: 'tenant-1' });
      mockDeleteByDocument.mockResolvedValue(undefined);
      mockDelete.mockResolvedValue(undefined);

      await service.deleteDocument('tenant-1', 'doc-1');

      expect(mockFindFirst).toHaveBeenCalledWith({
        where: { id: 'doc-1', tenantId: 'tenant-1' },
      });
      expect(mockDeleteByDocument).toHaveBeenCalledWith('doc-1', 'tenant-1');
      expect(mockDelete).toHaveBeenCalledWith({ where: { id: 'doc-1' } });
    });

    it('throws when document not found for tenant', async () => {
      mockFindFirst.mockResolvedValue(null);

      await expect(service.deleteDocument('tenant-1', 'doc-1')).rejects.toThrow(
        'Document doc-1 not found for tenant tenant-1',
      );
    });
  });

  describe('storage tracking', () => {
    async function flushFireAndForget(): Promise<void> {
      // bumpStorage runs detached; let two microtask ticks drain.
      await Promise.resolve();
      await Promise.resolve();
    }

    it('sets fileSize from Buffer.byteLength on ingest', async () => {
      const content = 'Hello, world! 你好';
      mockCreate.mockResolvedValue({ id: 'doc-1', tenantId: 'tenant-1', status: 'processing' });
      mockEmbedBatch.mockResolvedValue([[0.1, 0.2]]);
      mockBatchUpsert.mockResolvedValue(undefined);
      mockUpdate.mockResolvedValue({ id: 'doc-1' });

      await service.ingest('tenant-1', {
        type: 'CUSTOM',
        title: 'Greetings',
        content,
        metadata: {},
      });

      const createCall = mockCreate.mock.calls[0]![0];
      expect(createCall.data.fileSize).toBe(Buffer.byteLength(content, 'utf8'));
      // The byte count should exceed the JS string length for the Chinese chars.
      expect(createCall.data.fileSize).toBeGreaterThan(content.length);
    });

    it('triggers storage recompute after a successful ingest', async () => {
      mockAggregate.mockResolvedValueOnce({ _sum: { fileSize: 4096 } });
      mockCreate.mockResolvedValue({ id: 'doc-1', tenantId: 'tenant-1', status: 'processing' });
      mockEmbedBatch.mockResolvedValue([[0.1, 0.2]]);
      mockBatchUpsert.mockResolvedValue(undefined);
      mockUpdate.mockResolvedValue({ id: 'doc-1' });

      await service.ingest('tenant-1', {
        type: 'CUSTOM',
        title: 'X',
        content: 'small',
        metadata: {},
      });
      await flushFireAndForget();

      expect(mockAggregate).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1' },
        _sum: { fileSize: true },
      });
      const upsertCall = mockTenantUsageUpsert.mock.calls[0]![0];
      expect(upsertCall.update.totalStorage).toBe(4096);
      expect(upsertCall.create.totalStorage).toBe(4096);
    });

    it('triggers storage recompute after deleteDocument', async () => {
      mockAggregate.mockResolvedValueOnce({ _sum: { fileSize: 0 } });
      mockFindFirst.mockResolvedValue({ id: 'doc-1', tenantId: 'tenant-1' });
      mockDeleteByDocument.mockResolvedValue(undefined);
      mockDelete.mockResolvedValue(undefined);

      await service.deleteDocument('tenant-1', 'doc-1');
      await flushFireAndForget();

      expect(mockAggregate).toHaveBeenCalled();
      expect(mockTenantUsageUpsert).toHaveBeenCalled();
      const upsertCall = mockTenantUsageUpsert.mock.calls[0]![0];
      expect(upsertCall.update.totalStorage).toBe(0);
    });

    it('does not throw on ingest when recomputeStorage fails', async () => {
      mockAggregate.mockRejectedValueOnce(new Error('db down'));
      mockCreate.mockResolvedValue({ id: 'doc-1', tenantId: 'tenant-1', status: 'processing' });
      mockEmbedBatch.mockResolvedValue([[0.1, 0.2]]);
      mockBatchUpsert.mockResolvedValue(undefined);
      mockUpdate.mockResolvedValue({ id: 'doc-1' });

      await expect(
        service.ingest('tenant-1', {
          type: 'CUSTOM',
          title: 'X',
          content: 'oops',
          metadata: {},
        }),
      ).resolves.toBeDefined();

      await flushFireAndForget();
      // bumpStorage swallowed the error; ingest still resolved successfully.
    });

    it('isolates storage recompute by tenant', async () => {
      mockAggregate
        .mockResolvedValueOnce({ _sum: { fileSize: 100 } })
        .mockResolvedValueOnce({ _sum: { fileSize: 999 } });
      mockCreate.mockResolvedValue({ id: 'doc-1', tenantId: 'tenant-1', status: 'processing' });
      mockEmbedBatch.mockResolvedValue([[0.1]]);
      mockBatchUpsert.mockResolvedValue(undefined);
      mockUpdate.mockResolvedValue({});

      await service.ingest('tenant-A', { type: 'CUSTOM', title: 't', content: 'a', metadata: {} });
      await flushFireAndForget();
      await service.ingest('tenant-B', { type: 'CUSTOM', title: 't', content: 'b', metadata: {} });
      await flushFireAndForget();

      const calls = mockTenantUsageUpsert.mock.calls;
      const tenantA = calls.find((c) => c[0].create.tenantId === 'tenant-A');
      const tenantB = calls.find((c) => c[0].create.tenantId === 'tenant-B');
      expect(tenantA![0].create.totalStorage).toBe(100);
      expect(tenantB![0].create.totalStorage).toBe(999);
    });
  });

  describe('tenant isolation', () => {
    it('searches only within the specified tenant', async () => {
      mockEmbed.mockResolvedValue([0.1, 0.2]);
      mockSearch.mockResolvedValue([]);

      await service.search('tenant-A', { query: 'test', topK: 5 });

      expect(mockSearch).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant-A' }));
    });

    it('lists documents only for the specified tenant', async () => {
      mockFindMany.mockResolvedValue([]);

      await service.listDocuments('tenant-B');

      expect(mockFindMany).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-B' },
        orderBy: { createdAt: 'desc' },
      });
    });
  });
});
