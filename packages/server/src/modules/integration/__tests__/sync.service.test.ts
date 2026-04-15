import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Product } from '@chatforge/core';

// ── Database mock ──────────────────────────────────────────────────────────
// The Product row store is a Map keyed by `${tenantId}::${externalId}` so we
// can assert upsert, update, and delete semantics without a real Postgres.
const productStore = new Map<string, Record<string, unknown>>();

const mockKnowledgeDocFindMany = vi.fn();

const mockProductUpsert = vi.fn(
  async (args: {
    where: { tenantId_externalId: { tenantId: string; externalId: string } };
    create: Record<string, unknown>;
    update: Record<string, unknown>;
  }) => {
    const { tenantId, externalId } = args.where.tenantId_externalId;
    const key = `${tenantId}::${externalId}`;
    const existing = productStore.get(key);
    if (existing) {
      const next = { ...existing, ...args.update };
      productStore.set(key, next);
      return next;
    }
    const created = { tenantId, externalId, ...args.create };
    productStore.set(key, created);
    return created;
  },
);

const mockProductDeleteMany = vi.fn(
  async (args: { where: { tenantId: string; externalId: string } }) => {
    const key = `${args.where.tenantId}::${args.where.externalId}`;
    const existed = productStore.delete(key);
    return { count: existed ? 1 : 0 };
  },
);

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    knowledgeDocument: {
      findMany: mockKnowledgeDocFindMany,
    },
    product: {
      upsert: mockProductUpsert,
      deleteMany: mockProductDeleteMany,
    },
  }),
}));

// KnowledgeService ctor reads env — stub parseEnv.
vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    EMBEDDING_PROVIDER: 'openai',
    OPENAI_API_KEY: 'sk-test',
    EMBEDDING_MODEL: 'text-embedding-3-small',
    VECTOR_DIMENSIONS: 1536,
  }),
}));

// KnowledgeService itself is not the focus of these tests — stub it so sync
// proceeds past the knowledge-doc write.
const mockIngest = vi.fn().mockResolvedValue({ id: 'doc-new' });
const mockDeleteDocument = vi.fn().mockResolvedValue(undefined);
vi.mock('../../knowledge/knowledge.service.js', () => ({
  KnowledgeService: vi.fn().mockImplementation(() => ({
    ingest: mockIngest,
    deleteDocument: mockDeleteDocument,
  })),
}));

// WooCommerceAdapter.getAllProducts is controlled per-test.
const mockGetAllProducts = vi.fn();
vi.mock('../woocommerce.adapter.js', () => ({
  WooCommerceAdapter: vi.fn().mockImplementation(() => ({
    getAllProducts: mockGetAllProducts,
  })),
}));

import { productToDocument, hashContent, SyncService } from '../sync.service.js';
import type { WooCommerceConfig } from '../woocommerce.adapter.js';

const sampleProduct: Product = {
  id: '101',
  sourceId: '101',
  name: 'Surgical Scissors - Sharp/Blunt 14cm',
  slug: 'surgical-scissors',
  type: 'simple',
  description: 'High-quality stainless steel surgical scissors.',
  shortDescription: 'Sharp/Blunt surgical scissors, 14cm.',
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
  ],
  images: [],
  variants: [],
  attributes: { Material: 'Stainless Steel', Length: '14cm' },
  weight: '50',
  dimensions: { length: '14', width: '5', height: '1' },
  metadata: {},
  sourceUrl: 'https://surgicalshoppe.co.in/product/surgical-scissors/',
  updatedAt: '2026-03-15T10:30:00',
};

const variableProduct: Product = {
  id: '102',
  sourceId: '102',
  name: 'Disposable Surgical Gloves',
  slug: 'disposable-surgical-gloves',
  type: 'variable',
  description: 'Latex-free powder-free surgical gloves.',
  shortDescription: 'Latex-free gloves.',
  sku: 'DSG-LF',
  price: 350,
  priceHtml: '',
  onSale: false,
  stockStatus: 'in_stock',
  stockQuantity: null,
  categories: [{ id: '20', name: 'Gloves', slug: 'gloves' }],
  images: [],
  variants: [
    {
      id: '301',
      name: 'Size: Small',
      sku: 'DSG-LF-S',
      price: 350,
      stockStatus: 'in_stock',
      stockQuantity: 100,
      attributes: { Size: 'Small' },
    },
    {
      id: '302',
      name: 'Size: Medium',
      sku: 'DSG-LF-M',
      price: 350,
      stockStatus: 'in_stock',
      stockQuantity: 150,
      attributes: { Size: 'Medium' },
    },
    {
      id: '304',
      name: 'Size: XL',
      sku: 'DSG-LF-XL',
      price: 400,
      stockStatus: 'out_of_stock',
      stockQuantity: 0,
      attributes: { Size: 'XL' },
    },
  ],
  attributes: { Size: ['Small', 'Medium', 'Large', 'XL'] },
  weight: '200',
  dimensions: { length: '', width: '', height: '' },
  metadata: {},
  sourceUrl: 'https://surgicalshoppe.co.in/product/disposable-surgical-gloves/',
};

describe('productToDocument', () => {
  it('converts a simple product to a document string', () => {
    const doc = productToDocument(sampleProduct);

    expect(doc).toContain('Product: Surgical Scissors - Sharp/Blunt 14cm');
    expect(doc).toContain('SKU: SS-SB-14');
    expect(doc).toContain('Price: ₹450');
    expect(doc).toContain('Regular Price: ₹500');
    expect(doc).toContain('Sale Price: ₹450');
    expect(doc).toContain('Availability: In Stock');
    expect(doc).toContain('Stock Quantity: 25');
    expect(doc).toContain('Categories: Surgical Instruments');
    expect(doc).toContain('Material: Stainless Steel');
    expect(doc).toContain('Weight: 50');
    expect(doc).toContain('Product URL: https://surgicalshoppe.co.in/product/surgical-scissors/');
  });

  it('includes variant information for variable products', () => {
    const doc = productToDocument(variableProduct);

    expect(doc).toContain('Variants (3):');
    expect(doc).toContain('Size: Small');
    expect(doc).toContain('₹350 (In Stock)');
    expect(doc).toContain('₹400 (Out of Stock)');
  });

  it('includes array attributes formatted correctly', () => {
    const doc = productToDocument(variableProduct);
    expect(doc).toContain('Size: Small, Medium, Large, XL');
  });

  it('handles product with no sale price', () => {
    const noSaleProduct = { ...sampleProduct, onSale: false, salePrice: undefined, regularPrice: undefined };
    const doc = productToDocument(noSaleProduct);

    expect(doc).not.toContain('Regular Price');
    expect(doc).not.toContain('Sale Price');
  });

  it('handles out of stock product', () => {
    const oosProduct = { ...sampleProduct, stockStatus: 'out_of_stock' as const, stockQuantity: 0 };
    const doc = productToDocument(oosProduct);

    expect(doc).toContain('Availability: Out of Stock');
    expect(doc).toContain('Stock Quantity: 0');
  });
});

describe('SyncService.syncProducts — products table upsert', () => {
  const TENANT_ID = 'tenant-sync-1';
  const WC_CONFIG: WooCommerceConfig = {
    url: 'https://example.com',
    consumerKey: 'ck_test',
    consumerSecret: 'cs_test',
  };

  beforeEach(() => {
    productStore.clear();
    mockKnowledgeDocFindMany.mockReset();
    mockGetAllProducts.mockReset();
    mockProductUpsert.mockClear();
    mockProductDeleteMany.mockClear();
    mockIngest.mockClear();
    mockDeleteDocument.mockClear();
  });

  it('upserts a products row alongside the knowledge doc write', async () => {
    mockKnowledgeDocFindMany.mockResolvedValue([]);
    mockGetAllProducts.mockResolvedValue([sampleProduct]);

    const service = new SyncService();
    const result = await service.syncProducts(TENANT_ID, WC_CONFIG);

    // SyncResult still reflects knowledge-doc side only.
    expect(result).toEqual({ created: 1, updated: 0, deleted: 0 });
    expect(mockIngest).toHaveBeenCalledTimes(1);

    // Product row is upserted.
    expect(mockProductUpsert).toHaveBeenCalledTimes(1);
    const row = productStore.get(`${TENANT_ID}::${sampleProduct.sourceId}`);
    expect(row).toBeDefined();
    expect(row!['name']).toBe(sampleProduct.name);
    expect(row!['sku']).toBe('SS-SB-14');
    expect(row!['slug']).toBe('surgical-scissors');
    expect(row!['url']).toBe(sampleProduct.sourceUrl);
    expect(row!['description']).toBe(sampleProduct.shortDescription);
    expect(row!['categories']).toEqual(['Surgical Instruments']);
    expect(row!['images']).toEqual([]);
    // onSale=true → salePrice populated
    expect(String(row!['salePrice'])).toBe('450');
    expect(String(row!['price'])).toBe('450');
  });

  it('second sync pass with same content updates existing products row', async () => {
    mockKnowledgeDocFindMany.mockResolvedValue([]);
    mockGetAllProducts.mockResolvedValue([sampleProduct]);

    const service = new SyncService();
    await service.syncProducts(TENANT_ID, WC_CONFIG);

    // Simulate the knowledge doc now existing with the same content hash so
    // the knowledge side short-circuits, but the product upsert still runs.
    const content = productToDocument(sampleProduct);
    const contentHash = hashContent(content);
    mockKnowledgeDocFindMany.mockResolvedValue([
      {
        id: 'existing-doc-1',
        sourceId: sampleProduct.sourceId,
        metadata: { contentHash, productId: sampleProduct.sourceId },
      },
    ]);

    const result2 = await service.syncProducts(TENANT_ID, WC_CONFIG);
    expect(result2).toEqual({ created: 0, updated: 0, deleted: 0 });

    // Upsert called again with no duplicate-key error — only one row present.
    expect(mockProductUpsert).toHaveBeenCalledTimes(2);
    const keys = [...productStore.keys()];
    expect(keys).toHaveLength(1);
    expect(keys[0]).toBe(`${TENANT_ID}::${sampleProduct.sourceId}`);
  });

  it('propagates stockStatus from core Product verbatim to products.stockStatus', async () => {
    mockKnowledgeDocFindMany.mockResolvedValue([]);
    const oos: Product = { ...sampleProduct, stockStatus: 'out_of_stock', stockQuantity: 0 };
    mockGetAllProducts.mockResolvedValue([oos]);

    const service = new SyncService();
    await service.syncProducts(TENANT_ID, WC_CONFIG);

    const row = productStore.get(`${TENANT_ID}::${oos.sourceId}`);
    expect(row).toBeDefined();
    expect(row!['stockStatus']).toBe('out_of_stock');
    expect(row!['stockQuantity']).toBe(0);
  });

  it('delete path removes the products row when the knowledge doc is pruned', async () => {
    // Seed: products row exists for sourceId=999 from a prior sync.
    productStore.set(`${TENANT_ID}::999`, {
      tenantId: TENANT_ID,
      externalId: '999',
      name: 'Old Product',
    });

    mockKnowledgeDocFindMany.mockResolvedValue([
      { id: 'old-doc', sourceId: '999', metadata: { contentHash: 'stale' } },
    ]);
    mockGetAllProducts.mockResolvedValue([]); // product no longer in WC

    const service = new SyncService();
    const result = await service.syncProducts(TENANT_ID, WC_CONFIG);

    expect(result).toEqual({ created: 0, updated: 0, deleted: 1 });
    expect(mockDeleteDocument).toHaveBeenCalledWith(TENANT_ID, 'old-doc');
    expect(mockProductDeleteMany).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, externalId: '999' },
    });
    expect(productStore.has(`${TENANT_ID}::999`)).toBe(false);
  });
});

describe('hashContent', () => {
  it('produces consistent hashes for same content', () => {
    const hash1 = hashContent('test content');
    const hash2 = hashContent('test content');
    expect(hash1).toBe(hash2);
  });

  it('produces different hashes for different content', () => {
    const hash1 = hashContent('content A');
    const hash2 = hashContent('content B');
    expect(hash1).not.toBe(hash2);
  });

  it('returns a 64-character hex string (SHA-256)', () => {
    const hash = hashContent('test');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
