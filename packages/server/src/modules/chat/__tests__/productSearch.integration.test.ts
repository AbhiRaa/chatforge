import type { PrismaClient } from '@prisma/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import type { Product } from '@chatforge/core';
import type { EmbeddingProvider } from '../../../lib/embedding/types.js';
import type { VectorStore, VectorSearchResult } from '../../../lib/vector-store.js';
import { ProductSearchService, type ProductSearchResult } from '../productSearch.service.js';
import { productToDocument } from '../../integration/sync.service.js';

vi.mock('../../integration/sync.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../integration/sync.service.js')>();
  return {
    productToDocument: actual.productToDocument,
    hashContent: actual.hashContent,
    // SyncService depends on DB; provide a stub so the module loads
    SyncService: class {},
  };
});

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({}),
}));

// ---------------------------------------------------------------------------
// Mock factories
// ---------------------------------------------------------------------------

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

/**
 * Creates a mock products-table row from a core Product fixture. This mirrors
 * what Teammate A's sync writer populates into the `products` table.
 */
function productToRow(
  product: Product,
  tenantId: string = 'tenant-1',
): Record<string, unknown> {
  return {
    id: `internal-${product.sourceId}`,
    tenantId,
    externalId: product.sourceId,
    name: product.name,
    slug: product.slug ?? null,
    sku: product.sku ?? null,
    price: product.price ?? null,
    salePrice: product.salePrice ?? null,
    stockStatus: product.stockStatus ?? null,
    stockQuantity: product.stockQuantity ?? null,
    url: product.sourceUrl ?? null,
    images: product.images ?? [],
    categories: (product.categories ?? []).map((c) => c.name),
    description: product.shortDescription ?? product.description ?? null,
    raw: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

// ---------------------------------------------------------------------------
// Realistic product fixtures (based on WooCommerce fixture data)
// ---------------------------------------------------------------------------

const scissorsProduct: Product = {
  id: '101',
  sourceId: '101',
  name: 'Surgical Scissors - Sharp/Blunt 14cm',
  slug: 'surgical-scissors-sharp-blunt-14cm',
  type: 'simple',
  description: 'High-quality stainless steel surgical scissors. Suitable for general surgical procedures.',
  shortDescription: 'Sharp/Blunt surgical scissors, 14cm length.',
  sku: 'SS-SB-14',
  price: 450,
  regularPrice: 500,
  salePrice: 450,
  priceHtml: '',
  onSale: true,
  stockStatus: 'in_stock',
  stockQuantity: 25,
  categories: [
    { id: '10', name: 'Surgical Instruments', slug: 'surgical-instruments' },
    { id: '15', name: 'Scissors', slug: 'scissors' },
  ],
  images: [],
  variants: [],
  attributes: { Material: 'Stainless Steel', Length: '14cm' },
  weight: '50',
  dimensions: { length: '14', width: '5', height: '1' },
  metadata: {},
  sourceUrl: 'https://surgicalshoppe.co.in/product/surgical-scissors-sharp-blunt-14cm/',
  updatedAt: '2026-03-15T10:30:00',
};

const glovesProduct: Product = {
  id: '102',
  sourceId: '102',
  name: 'Disposable Surgical Gloves',
  slug: 'disposable-surgical-gloves',
  type: 'variable',
  description: 'Latex-free powder-free surgical gloves. Available in multiple sizes.',
  shortDescription: 'Latex-free disposable surgical gloves.',
  sku: 'DSG-LF',
  price: 350,
  priceHtml: '',
  onSale: false,
  stockStatus: 'in_stock',
  stockQuantity: null,
  categories: [{ id: '20', name: 'Gloves', slug: 'gloves' }],
  images: [],
  variants: [
    { id: '301', name: 'Size: Small', sku: 'DSG-LF-S', price: 350, stockStatus: 'in_stock', stockQuantity: 100, attributes: { Size: 'Small' } },
    { id: '302', name: 'Size: Medium', sku: 'DSG-LF-M', price: 350, stockStatus: 'in_stock', stockQuantity: 150, attributes: { Size: 'Medium' } },
  ],
  attributes: { Size: ['Small', 'Medium', 'Large', 'XL'] },
  weight: '200',
  dimensions: { length: '25', width: '15', height: '5' },
  metadata: {},
  sourceUrl: 'https://surgicalshoppe.co.in/product/disposable-surgical-gloves/',
  updatedAt: '2026-03-20T14:00:00',
};

/**
 * Converts a Product into a VectorSearchResult that mimics what pgvector would
 * return after the product is synced/embedded.
 */
function productToChunk(
  product: Product,
  overrides: Partial<VectorSearchResult> = {},
): VectorSearchResult {
  return {
    id: `chunk-${product.sourceId}-0`,
    documentId: `doc-${product.sourceId}`,
    score: 0.9,
    content: productToDocument(product),
    metadata: {
      title: product.name,
      productId: product.sourceId,
      contentHash: 'hash-' + product.sourceId,
      chunkIndex: 0,
    },
    ...overrides,
  };
}

/**
 * Wires the mock DB to return rows for the given fixtures when searchProducts
 * queries `product.findMany({ where: { tenantId, externalId: { in: [...] } } })`.
 */
function seedDb(
  db: MockDb,
  rowsByTenant: Record<string, Product[]>,
): void {
  db.product.findMany.mockImplementation(async (args: {
    where: { tenantId: string; externalId: { in: string[] } };
  }) => {
    const { tenantId, externalId } = args.where;
    const candidates = rowsByTenant[tenantId] ?? [];
    const wantedIds = new Set(externalId.in);
    return candidates
      .filter((p) => wantedIds.has(p.sourceId))
      .map((p) => productToRow(p, tenantId));
  });
}

// ---------------------------------------------------------------------------
// Integration tests
// ---------------------------------------------------------------------------

describe('ProductSearch integration — full pipeline', () => {
  let embeddingProvider: EmbeddingProvider;
  let vectorStore: VectorStore;
  let db: MockDb;
  let service: ProductSearchService;

  beforeEach(() => {
    vi.clearAllMocks();
    embeddingProvider = createMockEmbeddingProvider();
    vectorStore = createMockVectorStore();
    db = createMockDb();
    service = new ProductSearchService(
      embeddingProvider,
      vectorStore,
      db as unknown as PrismaClient,
    );
  });

  // -----------------------------------------------------------------------
  // 1. Full flow: query string → embedding → vector search → structured results
  // -----------------------------------------------------------------------
  describe('product query → RAG retrieval → structured results', () => {
    it('returns structured ProductSearchResult from a realistic WooCommerce product chunk', async () => {
      const chunk = productToChunk(scissorsProduct, { score: 0.94 });
      vi.mocked(vectorStore.search).mockResolvedValue([chunk]);
      seedDb(db, { 'tenant-1': [scissorsProduct] });

      const results = await service.searchProducts('tenant-1', 'surgical scissors');

      // Embedding was called with the user query
      expect(embeddingProvider.embed).toHaveBeenCalledWith('surgical scissors');

      // Vector store was called with the embedding and tenant scope
      expect(vectorStore.search).toHaveBeenCalledWith(
        expect.objectContaining({
          embedding: [0.1, 0.2, 0.3],
          tenantId: 'tenant-1',
        }),
      );

      expect(results).toHaveLength(1);
      const result = results[0] as ProductSearchResult;
      expect(result.id).toBe('101');
      expect(result.name).toBe('Surgical Scissors - Sharp/Blunt 14cm');
      expect(result.price).toBe(450);
      expect(result.description).toBe('Sharp/Blunt surgical scissors, 14cm length.');
      expect(result.sourceUrl).toBe(
        'https://surgicalshoppe.co.in/product/surgical-scissors-sharp-blunt-14cm/',
      );
      expect(result.stockStatus).toBe('in_stock');
      expect(result.score).toBe(0.94);
      expect(result.images).toEqual([]);
    });

    it('returns multiple products sorted by score descending', async () => {
      const scissorsChunk = productToChunk(scissorsProduct, { score: 0.92 });
      const glovesChunk = productToChunk(glovesProduct, { score: 0.88 });
      vi.mocked(vectorStore.search).mockResolvedValue([scissorsChunk, glovesChunk]);
      seedDb(db, { 'tenant-1': [scissorsProduct, glovesProduct] });

      const results = await service.searchProducts('tenant-1', 'surgical supplies');

      expect(results).toHaveLength(2);
      expect(results[0]!.name).toBe('Surgical Scissors - Sharp/Blunt 14cm');
      expect(results[1]!.name).toBe('Disposable Surgical Gloves');
      expect(results[0]!.score).toBeGreaterThan(results[1]!.score);
    });

    it('correctly parses variable product with variants from productToDocument format', async () => {
      const chunk = productToChunk(glovesProduct, { score: 0.87 });
      vi.mocked(vectorStore.search).mockResolvedValue([chunk]);
      seedDb(db, { 'tenant-1': [glovesProduct] });

      const results = await service.searchProducts('tenant-1', 'disposable gloves');

      expect(results).toHaveLength(1);
      const result = results[0] as ProductSearchResult;
      expect(result.id).toBe('102');
      expect(result.name).toBe('Disposable Surgical Gloves');
      expect(result.price).toBe(350);
      expect(result.description).toBe('Latex-free disposable surgical gloves.');
      expect(result.stockStatus).toBe('in_stock');
      expect(result.sourceUrl).toBe(
        'https://surgicalshoppe.co.in/product/disposable-surgical-gloves/',
      );
    });
  });

  // -----------------------------------------------------------------------
  // 2. Tenant isolation
  // -----------------------------------------------------------------------
  describe('tenant isolation', () => {
    it('passes the correct tenantId to the vector store and returns only that tenant results', async () => {
      // Tenant A has scissors
      const tenantAChunks = [productToChunk(scissorsProduct, { score: 0.95 })];

      // Tenant B has gloves
      const tenantBChunks = [productToChunk(glovesProduct, { score: 0.90 })];

      // The vector store mock differentiates by tenantId argument
      vi.mocked(vectorStore.search).mockImplementation(async (params) => {
        if (params.tenantId === 'tenant-A') return tenantAChunks;
        if (params.tenantId === 'tenant-B') return tenantBChunks;
        return [];
      });

      seedDb(db, {
        'tenant-A': [scissorsProduct],
        'tenant-B': [glovesProduct],
      });

      const resultsA = await service.searchProducts('tenant-A', 'medical supplies');
      const resultsB = await service.searchProducts('tenant-B', 'medical supplies');

      expect(resultsA).toHaveLength(1);
      expect(resultsA[0]!.name).toBe('Surgical Scissors - Sharp/Blunt 14cm');

      expect(resultsB).toHaveLength(1);
      expect(resultsB[0]!.name).toBe('Disposable Surgical Gloves');

      // Verify the tenantId was correctly threaded through to the vector store
      expect(vectorStore.search).toHaveBeenCalledTimes(2);
      expect(vectorStore.search).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-A' }),
      );
      expect(vectorStore.search).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-B' }),
      );
    });

    it('does not leak data between tenants when vector store returns empty for a tenant', async () => {
      vi.mocked(vectorStore.search).mockImplementation(async (params) => {
        if (params.tenantId === 'tenant-A') {
          return [productToChunk(scissorsProduct, { score: 0.95 })];
        }
        return []; // tenant-B has no products
      });
      seedDb(db, { 'tenant-A': [scissorsProduct] });

      const resultsA = await service.searchProducts('tenant-A', 'scissors');
      const resultsB = await service.searchProducts('tenant-B', 'scissors');

      expect(resultsA).toHaveLength(1);
      expect(resultsB).toHaveLength(0);
    });
  });

  // -----------------------------------------------------------------------
  // 3. Search with realistic WooCommerce data
  // -----------------------------------------------------------------------
  describe('search with WooCommerce fixture data', () => {
    it('parses a simple product with sale price from productToDocument output', async () => {
      const content = productToDocument(scissorsProduct);

      // Verify the document content has the expected fields
      expect(content).toContain('Product: Surgical Scissors');
      expect(content).toContain('Price: ₹450');
      expect(content).toContain('Availability: In Stock');
      expect(content).toContain('Product URL:');

      // Now verify the full pipeline parses it back correctly
      const chunk: VectorSearchResult = {
        id: 'chunk-wc-101',
        documentId: 'doc-wc-101',
        score: 0.91,
        content,
        metadata: {
          title: scissorsProduct.name,
          productId: scissorsProduct.sourceId,
          contentHash: 'wc-hash-101',
          chunkIndex: 0,
        },
      };
      vi.mocked(vectorStore.search).mockResolvedValue([chunk]);
      seedDb(db, { 'tenant-1': [scissorsProduct] });

      const results = await service.searchProducts('tenant-1', 'scissors');

      expect(results).toHaveLength(1);
      const r = results[0] as ProductSearchResult;
      expect(r.name).toBe('Surgical Scissors - Sharp/Blunt 14cm');
      expect(r.price).toBe(450);
      expect(r.stockStatus).toBe('in_stock');
      expect(r.sourceUrl).toContain('surgical-scissors');
    });

    it('parses a variable product with variants from productToDocument output', async () => {
      const content = productToDocument(glovesProduct);

      // The document should mention variants
      expect(content).toContain('Variants (2):');
      expect(content).toContain('Size: Small');
      expect(content).toContain('Size: Medium');

      const chunk: VectorSearchResult = {
        id: 'chunk-wc-102',
        documentId: 'doc-wc-102',
        score: 0.89,
        content,
        metadata: {
          title: glovesProduct.name,
          productId: glovesProduct.sourceId,
          contentHash: 'wc-hash-102',
          chunkIndex: 0,
        },
      };
      vi.mocked(vectorStore.search).mockResolvedValue([chunk]);
      seedDb(db, { 'tenant-1': [glovesProduct] });

      const results = await service.searchProducts('tenant-1', 'gloves');

      expect(results).toHaveLength(1);
      const r = results[0] as ProductSearchResult;
      expect(r.name).toBe('Disposable Surgical Gloves');
      expect(r.price).toBe(350);
      expect(r.stockStatus).toBe('in_stock');
    });

    it('handles out-of-stock product from WooCommerce', async () => {
      const outOfStockProduct: Product = {
        ...scissorsProduct,
        id: '200',
        sourceId: '200',
        name: 'Discontinued Scalpel',
        stockStatus: 'out_of_stock',
        stockQuantity: 0,
        sourceUrl: 'https://surgicalshoppe.co.in/product/discontinued-scalpel/',
      };

      const content = productToDocument(outOfStockProduct);
      const chunk: VectorSearchResult = {
        id: 'chunk-wc-200',
        documentId: 'doc-wc-200',
        score: 0.80,
        content,
        metadata: {
          title: outOfStockProduct.name,
          productId: '200',
          contentHash: 'wc-hash-200',
          chunkIndex: 0,
        },
      };
      vi.mocked(vectorStore.search).mockResolvedValue([chunk]);
      seedDb(db, { 'tenant-1': [outOfStockProduct] });

      const results = await service.searchProducts('tenant-1', 'scalpel');

      expect(results).toHaveLength(1);
      expect(results[0]!.stockStatus).toBe('out_of_stock');
    });
  });

  // -----------------------------------------------------------------------
  // 4. Empty results
  // -----------------------------------------------------------------------
  describe('empty results', () => {
    it('returns an empty array when vector store returns no matches', async () => {
      vi.mocked(vectorStore.search).mockResolvedValue([]);

      const results = await service.searchProducts('tenant-1', 'unicorn horn');

      expect(results).toEqual([]);
    });

    it('returns an empty array when all results are non-product chunks (FAQ, policy)', async () => {
      const faqChunk: VectorSearchResult = {
        id: 'chunk-faq-1',
        documentId: 'doc-faq-1',
        score: 0.95,
        content: 'FAQ: What is your return policy?\nWe accept returns within 30 days.',
        metadata: {
          title: 'Return Policy FAQ',
          chunkIndex: 0,
          // No productId — this is an FAQ
        },
      };
      const policyChunk: VectorSearchResult = {
        id: 'chunk-policy-1',
        documentId: 'doc-policy-1',
        score: 0.90,
        content: 'Shipping Policy: We ship within 2-3 business days.',
        metadata: {
          title: 'Shipping Policy',
          chunkIndex: 0,
          // No productId
        },
      };
      vi.mocked(vectorStore.search).mockResolvedValue([faqChunk, policyChunk]);

      const results = await service.searchProducts('tenant-1', 'return policy');

      expect(results).toEqual([]);
    });
  });

  // -----------------------------------------------------------------------
  // 5. Result limit enforcement
  // -----------------------------------------------------------------------
  describe('result limit enforcement', () => {
    it('caps results at the specified limit', async () => {
      // Create 8 unique product chunks
      const products: Product[] = Array.from({ length: 8 }, (_, i) => ({
        ...scissorsProduct,
        id: `${300 + i}`,
        sourceId: `${300 + i}`,
        name: `Medical Product ${i + 1}`,
        sourceUrl: `https://surgicalshoppe.co.in/product/product-${i}/`,
      }));

      const chunks = products.map((product, i) =>
        productToChunk(product, {
          id: `chunk-${product.sourceId}`,
          documentId: `doc-${product.sourceId}`,
          score: 0.95 - i * 0.03,
          metadata: {
            title: product.name,
            productId: product.sourceId,
            contentHash: `hash-${product.sourceId}`,
            chunkIndex: 0,
          },
        }),
      );

      vi.mocked(vectorStore.search).mockResolvedValue(chunks);
      seedDb(db, { 'tenant-1': products });

      const results = await service.searchProducts('tenant-1', 'medical equipment', 3);

      expect(results).toHaveLength(3);
      // Verify the top 3 by score are returned
      expect(results[0]!.score).toBe(0.95);
      expect(results[1]!.score).toBeCloseTo(0.92);
      expect(results[2]!.score).toBeCloseTo(0.89);
    });

    it('returns fewer than limit when fewer products exist', async () => {
      const chunk = productToChunk(scissorsProduct, { score: 0.9 });
      vi.mocked(vectorStore.search).mockResolvedValue([chunk]);
      seedDb(db, { 'tenant-1': [scissorsProduct] });

      const results = await service.searchProducts('tenant-1', 'scissors', 10);

      expect(results).toHaveLength(1);
    });

    it('sends topK = limit * 3 to vector store to account for deduplication', async () => {
      vi.mocked(vectorStore.search).mockResolvedValue([]);

      await service.searchProducts('tenant-1', 'test', 7);

      expect(vectorStore.search).toHaveBeenCalledWith(
        expect.objectContaining({ topK: 21 }),
      );
    });

    it('caps topK at 60 for large limits', async () => {
      vi.mocked(vectorStore.search).mockResolvedValue([]);

      await service.searchProducts('tenant-1', 'test', 20);

      // 20 * 3 = 60, should not exceed 60
      expect(vectorStore.search).toHaveBeenCalledWith(
        expect.objectContaining({ topK: 60 }),
      );
    });

    it('deduplicates multi-chunk products before enforcing limit', async () => {
      // Two chunks for the same product + one different product
      const chunk1A = productToChunk(scissorsProduct, {
        id: 'chunk-101-0',
        score: 0.95,
        metadata: { title: scissorsProduct.name, productId: '101', contentHash: 'h1', chunkIndex: 0 },
      });
      const chunk1B = productToChunk(scissorsProduct, {
        id: 'chunk-101-1',
        score: 0.90,
        metadata: { title: scissorsProduct.name, productId: '101', contentHash: 'h1', chunkIndex: 1 },
      });
      const chunk2 = productToChunk(glovesProduct, {
        id: 'chunk-102-0',
        score: 0.85,
        metadata: { title: glovesProduct.name, productId: '102', contentHash: 'h2', chunkIndex: 0 },
      });

      vi.mocked(vectorStore.search).mockResolvedValue([chunk1A, chunk1B, chunk2]);
      seedDb(db, { 'tenant-1': [scissorsProduct, glovesProduct] });

      const results = await service.searchProducts('tenant-1', 'surgical', 5);

      // Should have 2 unique products, not 3 entries
      expect(results).toHaveLength(2);
      expect(results[0]!.id).toBe('101');
      expect(results[0]!.score).toBe(0.95); // keeps highest score
      expect(results[1]!.id).toBe('102');
    });
  });
});
