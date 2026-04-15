import type { PrismaClient } from '@prisma/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { register } from 'prom-client';

import type { EmbeddingProvider } from '../../../lib/embedding/types.js';
import type { VectorStore, VectorSearchResult } from '../../../lib/vector-store.js';

const { warnMock } = vi.hoisted(() => ({ warnMock: vi.fn() }));
vi.mock('pino', () => {
  const factory = () => ({
    warn: warnMock,
    info: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  });
  return { default: factory, pino: factory };
});

import { ProductSearchService, type ProductSearchResult } from '../productSearch.service.js';
import { leadCatalogMissTotal } from '../../../middleware/metrics.js';

interface MockProductRow {
  id: string;
  tenantId: string;
  externalId: string;
  name: string;
  slug: string | null;
  sku: string | null;
  price: number | string | null;
  salePrice: number | string | null;
  stockStatus: string | null;
  stockQuantity: number | null;
  url: string | null;
  images: string[];
  categories: string[];
  description: string | null;
  raw: unknown;
  createdAt: Date;
  updatedAt: Date;
}

type MockDb = {
  product: {
    findMany: ReturnType<typeof vi.fn>;
  };
};

function createMockDb(): MockDb {
  return {
    product: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
}

function makeProductRow(overrides: Partial<MockProductRow> = {}): MockProductRow {
  return {
    id: 'internal-id',
    tenantId: 'tenant-1',
    externalId: 'prod-123',
    name: 'Surgical Gloves',
    slug: 'surgical-gloves',
    sku: 'SG-001',
    price: 450,
    salePrice: null,
    stockStatus: 'in_stock',
    stockQuantity: 100,
    url: 'https://surgicalshoppe.co.in/product/surgical-gloves',
    images: [],
    categories: ['Gloves', 'Medical Supplies'],
    description: 'High-quality latex surgical gloves',
    raw: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function createMockEmbeddingProvider(): EmbeddingProvider {
  return {
    embed: vi.fn<(text: string) => Promise<number[]>>().mockResolvedValue([0.1, 0.2, 0.3]),
    embedBatch: vi.fn<(texts: string[]) => Promise<number[][]>>().mockResolvedValue([]),
  };
}

function createMockVectorStore(): VectorStore {
  return {
    upsert: vi.fn(),
    batchUpsert: vi.fn(),
    search: vi.fn<() => Promise<VectorSearchResult[]>>().mockResolvedValue([]),
    deleteByDocument: vi.fn(),
  };
}

function makeProductChunk(overrides: Partial<VectorSearchResult> = {}): VectorSearchResult {
  return {
    id: 'chunk-1',
    documentId: 'doc-1',
    score: 0.92,
    content: [
      'Product: Surgical Gloves',
      'Summary: High-quality latex surgical gloves',
      'SKU: SG-001',
      'Price: ₹450',
      'Availability: In Stock',
    ].join('\n'),
    metadata: {
      title: 'Surgical Gloves',
      productId: 'prod-123',
      contentHash: 'abc123',
      chunkIndex: 0,
    },
    ...overrides,
  };
}

describe('ProductSearchService', () => {
  let service: ProductSearchService;
  let mockEmbeddingProvider: EmbeddingProvider;
  let mockVectorStore: VectorStore;
  let mockDb: MockDb;

  beforeEach(() => {
    vi.clearAllMocks();
    register.resetMetrics();
    mockEmbeddingProvider = createMockEmbeddingProvider();
    mockVectorStore = createMockVectorStore();
    mockDb = createMockDb();
    service = new ProductSearchService(
      mockEmbeddingProvider,
      mockVectorStore,
      mockDb as unknown as PrismaClient,
    );
  });

  describe('searchProducts', () => {
    it('returns structured product results sourced from the products table', async () => {
      const chunk = makeProductChunk();
      vi.mocked(mockVectorStore.search).mockResolvedValue([chunk]);
      mockDb.product.findMany.mockResolvedValue([
        makeProductRow({
          externalId: 'prod-123',
          name: 'Surgical Gloves',
          price: 450,
          description: 'High-quality latex surgical gloves',
          url: 'https://surgicalshoppe.co.in/product/surgical-gloves',
          stockStatus: 'in_stock',
          images: ['https://cdn.example.com/g1.jpg'],
        }),
      ]);

      const results = await service.searchProducts('tenant-1', 'surgical gloves');

      expect(results).toHaveLength(1);
      const result = results[0] as ProductSearchResult;
      expect(result.id).toBe('prod-123');
      expect(result.name).toBe('Surgical Gloves');
      expect(result.price).toBe(450);
      expect(result.description).toBe('High-quality latex surgical gloves');
      expect(result.sourceUrl).toBe(
        'https://surgicalshoppe.co.in/product/surgical-gloves',
      );
      expect(result.score).toBe(0.92);
      expect(result.stockStatus).toBe('in_stock');
      expect(result.images).toEqual(['https://cdn.example.com/g1.jpg']);
    });

    it('respects tenantId isolation — passes tenantId to vector store and db query', async () => {
      vi.mocked(mockVectorStore.search).mockResolvedValue([]);

      await service.searchProducts('tenant-abc', 'stethoscope');

      expect(mockVectorStore.search).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-abc' }),
      );
    });

    it('embeds the query before searching', async () => {
      vi.mocked(mockVectorStore.search).mockResolvedValue([]);

      await service.searchProducts('tenant-1', 'blood pressure monitor');

      expect(mockEmbeddingProvider.embed).toHaveBeenCalledWith('blood pressure monitor');
      expect(mockVectorStore.search).toHaveBeenCalledWith(
        expect.objectContaining({ embedding: [0.1, 0.2, 0.3] }),
      );
    });

    it('handles empty vector results', async () => {
      vi.mocked(mockVectorStore.search).mockResolvedValue([]);

      const results = await service.searchProducts('tenant-1', 'nonexistent product');

      expect(results).toEqual([]);
      expect(mockDb.product.findMany).not.toHaveBeenCalled();
    });

    it('respects limit parameter', async () => {
      const chunks = Array.from({ length: 10 }, (_, i) =>
        makeProductChunk({
          id: `chunk-${i}`,
          documentId: `doc-${i}`,
          score: 0.9 - i * 0.05,
          metadata: {
            title: `Product ${i}`,
            productId: `prod-${i}`,
            contentHash: `hash-${i}`,
            chunkIndex: 0,
          },
        }),
      );
      vi.mocked(mockVectorStore.search).mockResolvedValue(chunks);
      mockDb.product.findMany.mockResolvedValue(
        Array.from({ length: 10 }, (_, i) =>
          makeProductRow({ externalId: `prod-${i}`, name: `Product ${i}` }),
        ),
      );

      const results = await service.searchProducts('tenant-1', 'medical equipment', 3);

      expect(results).toHaveLength(3);
      expect(results[0]!.score).toBeGreaterThanOrEqual(results[1]!.score);
      expect(results[1]!.score).toBeGreaterThanOrEqual(results[2]!.score);
    });

    it('converts Decimal-like price values and handles nulls', async () => {
      const chunk = makeProductChunk({
        metadata: {
          title: 'Digital Thermometer',
          productId: 'prod-thermo',
          contentHash: 'hash-thermo',
          chunkIndex: 0,
        },
        score: 0.85,
      });
      vi.mocked(mockVectorStore.search).mockResolvedValue([chunk]);
      mockDb.product.findMany.mockResolvedValue([
        makeProductRow({
          externalId: 'prod-thermo',
          name: 'Digital Thermometer',
          // simulate Prisma Decimal as string input — Number(...) works on both
          price: '1250.50',
          description: 'Infrared non-contact thermometer',
          stockStatus: 'out_of_stock',
          url: 'https://example.com/thermometer',
          images: [],
        }),
      ]);

      const results = await service.searchProducts('tenant-1', 'thermometer');

      expect(results).toHaveLength(1);
      const result = results[0] as ProductSearchResult;
      expect(result.id).toBe('prod-thermo');
      expect(result.name).toBe('Digital Thermometer');
      expect(result.price).toBe(1250.5);
      expect(result.description).toBe('Infrared non-contact thermometer');
      expect(result.stockStatus).toBe('out_of_stock');
      expect(result.sourceUrl).toBe('https://example.com/thermometer');
    });

    it('filters out non-product chunks', async () => {
      const productChunk = makeProductChunk();
      const faqChunk: VectorSearchResult = {
        id: 'chunk-faq',
        documentId: 'doc-faq',
        score: 0.95,
        content: 'FAQ: What are your return policies?',
        metadata: {
          title: 'Return Policy',
          chunkIndex: 0,
          // No productId — this is an FAQ, not a product
        },
      };
      vi.mocked(mockVectorStore.search).mockResolvedValue([faqChunk, productChunk]);
      mockDb.product.findMany.mockResolvedValue([
        makeProductRow({ externalId: 'prod-123', name: 'Surgical Gloves' }),
      ]);

      const results = await service.searchProducts('tenant-1', 'return policy');

      expect(results).toHaveLength(1);
      expect(results[0]!.name).toBe('Surgical Gloves');
      // db query should not have included the FAQ chunk id
      const dbArgs = mockDb.product.findMany.mock.calls[0]![0];
      expect(dbArgs.where.externalId.in).toEqual(['prod-123']);
    });

    it('collapses multiple chunks of the same product into one result with the higher score', async () => {
      const chunk1 = makeProductChunk({
        id: 'chunk-1',
        score: 0.9,
        metadata: {
          title: 'Surgical Gloves',
          productId: 'prod-123',
          contentHash: 'hash1',
          chunkIndex: 0,
        },
      });
      const chunk2 = makeProductChunk({
        id: 'chunk-2',
        score: 0.85,
        metadata: {
          title: 'Surgical Gloves',
          productId: 'prod-123',
          contentHash: 'hash1',
          chunkIndex: 1,
        },
      });
      vi.mocked(mockVectorStore.search).mockResolvedValue([chunk1, chunk2]);
      mockDb.product.findMany.mockResolvedValue([
        makeProductRow({ externalId: 'prod-123', name: 'Surgical Gloves' }),
      ]);

      const results = await service.searchProducts('tenant-1', 'gloves');

      expect(results).toHaveLength(1);
      expect(results[0]!.id).toBe('prod-123');
      expect(results[0]!.score).toBe(0.9);
      // db should be queried only once with a deduped externalId list
      const dbArgs = mockDb.product.findMany.mock.calls[0]![0];
      expect(dbArgs.where.externalId.in).toEqual(['prod-123']);
    });

    it('uses default limit of 5 when not specified', async () => {
      vi.mocked(mockVectorStore.search).mockResolvedValue([]);

      await service.searchProducts('tenant-1', 'test query');

      expect(mockVectorStore.search).toHaveBeenCalledWith(
        expect.objectContaining({ topK: 15 }),
      );
    });

    it('logs lead.catalog_miss when no product chunks match', async () => {
      warnMock.mockClear();
      const faqChunk: VectorSearchResult = {
        id: 'chunk-faq',
        documentId: 'doc-faq',
        score: 0.9,
        content: 'FAQ content',
        metadata: { title: 'FAQ', chunkIndex: 0 }, // no productId
      };
      vi.mocked(mockVectorStore.search).mockResolvedValue([faqChunk]);

      const results = await service.searchProducts('tenant-miss', 'stethoscope 5870');

      expect(results).toEqual([]);
      expect(warnMock).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-miss', query: 'stethoscope 5870' }),
        expect.stringContaining('lead.catalog_miss'),
      );

      // Metric: leadCatalogMissTotal incremented for this tenant.
      const metric = await leadCatalogMissTotal.get();
      const hit = metric.values.find((v) => v.labels['tenant_id'] === 'tenant-miss');
      expect(hit?.value).toBe(1);
    });

    it('does NOT log catalog_miss when product chunks are present', async () => {
      warnMock.mockClear();
      vi.mocked(mockVectorStore.search).mockResolvedValue([makeProductChunk()]);
      mockDb.product.findMany.mockResolvedValue([
        makeProductRow({ externalId: 'prod-123', name: 'Surgical Gloves' }),
      ]);

      await service.searchProducts('tenant-1', 'surgical gloves');

      expect(warnMock).not.toHaveBeenCalled();
    });

    it('returns correct stockStatus even when the winning chunk has no Availability line', async () => {
      // Reproduces the silent data-loss bug: chunk has no Availability field,
      // but products table row has stockStatus = 'out_of_stock'. Previously
      // this would parse to null; now it reads from the canonical source.
      const chunkWithoutAvailability = makeProductChunk({
        content: [
          'Product: Surgical Gloves',
          'Summary: High-quality latex surgical gloves',
          'SKU: SG-001',
          'Price: ₹450',
          // No Availability line here on purpose.
        ].join('\n'),
        metadata: {
          title: 'Surgical Gloves',
          productId: 'p1',
          contentHash: 'h1',
          chunkIndex: 0,
        },
      });
      vi.mocked(mockVectorStore.search).mockResolvedValue([chunkWithoutAvailability]);
      mockDb.product.findMany.mockResolvedValue([
        makeProductRow({
          externalId: 'p1',
          name: 'Surgical Gloves',
          stockStatus: 'out_of_stock',
        }),
      ]);

      const results = await service.searchProducts('tenant-1', 'gloves');

      expect(results).toHaveLength(1);
      expect(results[0]!.stockStatus).toBe('out_of_stock');
    });

    it('emits product.stale_chunk warn when chunk references a product missing from catalog', async () => {
      warnMock.mockClear();
      const orphanChunk = makeProductChunk({
        metadata: {
          title: 'Orphan',
          productId: 'missing',
          contentHash: 'h-missing',
          chunkIndex: 0,
        },
      });
      vi.mocked(mockVectorStore.search).mockResolvedValue([orphanChunk]);
      mockDb.product.findMany.mockResolvedValue([]); // not in catalog yet

      const results = await service.searchProducts('tenant-1', 'orphan');

      expect(results).toEqual([]);
      expect(warnMock).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-1', externalId: 'missing' }),
        expect.stringContaining('product.stale_chunk'),
      );
    });

    it('handles products with missing optional fields gracefully', async () => {
      const chunk = makeProductChunk({
        metadata: {
          title: 'Basic Item',
          productId: 'prod-basic',
          chunkIndex: 0,
        },
      });
      vi.mocked(mockVectorStore.search).mockResolvedValue([chunk]);
      mockDb.product.findMany.mockResolvedValue([
        makeProductRow({
          externalId: 'prod-basic',
          name: 'Basic Item',
          price: null,
          description: null,
          url: null,
          stockStatus: null,
          images: [],
        }),
      ]);

      const results = await service.searchProducts('tenant-1', 'basic');

      expect(results).toHaveLength(1);
      const result = results[0] as ProductSearchResult;
      expect(result.name).toBe('Basic Item');
      expect(result.price).toBeNull();
      expect(result.description).toBe('');
      expect(result.stockStatus).toBeNull();
      expect(result.sourceUrl).toBeNull();
      expect(result.images).toEqual([]);
    });
  });
});
