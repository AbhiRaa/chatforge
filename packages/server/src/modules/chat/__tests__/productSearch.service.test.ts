import { describe, it, expect, vi, beforeEach } from 'vitest';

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
      'Description: Premium latex surgical gloves suitable for medical procedures',
      'SKU: SG-001',
      'Price: ₹450',
      'Availability: In Stock',
      'Stock Quantity: 100',
      'Categories: Gloves, Medical Supplies',
      'Product URL: https://surgicalshoppe.co.in/product/surgical-gloves',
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

  beforeEach(() => {
    vi.clearAllMocks();
    mockEmbeddingProvider = createMockEmbeddingProvider();
    mockVectorStore = createMockVectorStore();
    service = new ProductSearchService(mockEmbeddingProvider, mockVectorStore);
  });

  describe('searchProducts', () => {
    it('returns structured product results from vector search', async () => {
      const chunk = makeProductChunk();
      vi.mocked(mockVectorStore.search).mockResolvedValue([chunk]);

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
      expect(result.images).toEqual([]);
    });

    it('respects tenantId isolation — passes tenantId to vector store', async () => {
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

    it('handles empty results', async () => {
      vi.mocked(mockVectorStore.search).mockResolvedValue([]);

      const results = await service.searchProducts('tenant-1', 'nonexistent product');

      expect(results).toEqual([]);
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

      const results = await service.searchProducts('tenant-1', 'medical equipment', 3);

      expect(results).toHaveLength(3);
      expect(results[0]!.score).toBeGreaterThanOrEqual(results[1]!.score);
      expect(results[1]!.score).toBeGreaterThanOrEqual(results[2]!.score);
    });

    it('parses metadata correctly into ProductSearchResult shape', async () => {
      const chunk = makeProductChunk({
        content: [
          'Product: Digital Thermometer',
          'Summary: Infrared non-contact thermometer',
          'SKU: DT-100',
          'Price: ₹1,250.50',
          'Availability: Out of Stock',
          'Product URL: https://example.com/thermometer',
        ].join('\n'),
        metadata: {
          title: 'Digital Thermometer',
          productId: 'prod-thermo',
          contentHash: 'hash-thermo',
          chunkIndex: 0,
        },
        score: 0.85,
      });
      vi.mocked(mockVectorStore.search).mockResolvedValue([chunk]);

      const results = await service.searchProducts('tenant-1', 'thermometer');

      expect(results).toHaveLength(1);
      const result = results[0] as ProductSearchResult;
      expect(result.id).toBe('prod-thermo');
      expect(result.name).toBe('Digital Thermometer');
      expect(result.price).toBe(1250.50);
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

      const results = await service.searchProducts('tenant-1', 'return policy');

      expect(results).toHaveLength(1);
      expect(results[0]!.name).toBe('Surgical Gloves');
    });

    it('deduplicates multiple chunks from the same product', async () => {
      const chunk1 = makeProductChunk({
        id: 'chunk-1',
        score: 0.90,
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

      const results = await service.searchProducts('tenant-1', 'gloves');

      expect(results).toHaveLength(1);
      expect(results[0]!.id).toBe('prod-123');
      expect(results[0]!.score).toBe(0.90); // Keeps higher score
    });

    it('uses default limit of 5 when not specified', async () => {
      vi.mocked(mockVectorStore.search).mockResolvedValue([]);

      await service.searchProducts('tenant-1', 'test query');

      // topK should be limit * 3 = 15 (to account for deduplication)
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
    });

    it('does NOT log catalog_miss when product chunks are present', async () => {
      warnMock.mockClear();
      vi.mocked(mockVectorStore.search).mockResolvedValue([makeProductChunk()]);

      await service.searchProducts('tenant-1', 'surgical gloves');

      expect(warnMock).not.toHaveBeenCalled();
    });

    it('handles content with missing fields gracefully', async () => {
      const minimalChunk: VectorSearchResult = {
        id: 'chunk-minimal',
        documentId: 'doc-minimal',
        score: 0.7,
        content: 'Product: Basic Item',
        metadata: {
          title: 'Basic Item',
          productId: 'prod-basic',
          chunkIndex: 0,
        },
      };
      vi.mocked(mockVectorStore.search).mockResolvedValue([minimalChunk]);

      const results = await service.searchProducts('tenant-1', 'basic');

      expect(results).toHaveLength(1);
      const result = results[0] as ProductSearchResult;
      expect(result.name).toBe('Basic Item');
      expect(result.price).toBeNull();
      expect(result.description).toBe('');
      expect(result.stockStatus).toBeNull();
      expect(result.sourceUrl).toBeNull();
    });
  });
});
