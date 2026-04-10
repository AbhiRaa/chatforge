import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CustomAdapter } from '../custom.adapter.js';

const mockDb = {
  knowledgeDocument: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    count: vi.fn(),
  },
};

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => mockDb,
}));

describe('CustomAdapter', () => {
  let adapter: CustomAdapter;

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new CustomAdapter({ tenantId: 'tenant-1' });
  });

  describe('getProducts', () => {
    it('should return paginated products from knowledge documents', async () => {
      const docs = [
        {
          id: 'doc-1',
          sourceId: 'prod-1',
          title: 'Test Product',
          content: 'A great product',
          sourceUrl: 'https://example.com/product',
          metadata: { price: '99.99', sku: 'TP-001' },
        },
      ];
      mockDb.knowledgeDocument.findMany.mockResolvedValue(docs);
      mockDb.knowledgeDocument.count.mockResolvedValue(1);

      const result = await adapter.getProducts(1, 10);

      expect(result.items).toHaveLength(1);
      expect(result.items[0]!.name).toBe('Test Product');
      expect(result.items[0]!.sourceId).toBe('prod-1');
      expect(result.total).toBe(1);
      expect(result.page).toBe(1);
    });
  });

  describe('getProduct', () => {
    it('should return a product by sourceId', async () => {
      mockDb.knowledgeDocument.findFirst.mockResolvedValue({
        id: 'doc-1',
        sourceId: 'prod-1',
        title: 'Test Product',
        content: 'Description',
        sourceUrl: null,
        metadata: {},
      });

      const result = await adapter.getProduct('prod-1');

      expect(result.name).toBe('Test Product');
      expect(result.sourceId).toBe('prod-1');
    });

    it('should throw 404 if product not found', async () => {
      mockDb.knowledgeDocument.findFirst.mockResolvedValue(null);

      await expect(adapter.getProduct('nonexistent')).rejects.toThrow('Product not found');
    });
  });

  describe('searchProducts', () => {
    it('should search products by title/content', async () => {
      mockDb.knowledgeDocument.findMany.mockResolvedValue([
        {
          id: 'doc-1',
          sourceId: 'prod-1',
          title: 'Surgical Gloves',
          content: 'High quality surgical gloves',
          sourceUrl: null,
          metadata: {},
        },
      ]);

      const result = await adapter.searchProducts('gloves');

      expect(result).toHaveLength(1);
      expect(result[0]!.name).toBe('Surgical Gloves');
    });
  });

  describe('order methods', () => {
    it('getCategories should return empty array', async () => {
      const result = await adapter.getCategories();
      expect(result).toEqual([]);
    });

    it('getOrder should return null', async () => {
      const result = await adapter.getOrder('123');
      expect(result).toBeNull();
    });

    it('getOrdersByEmail should return empty array', async () => {
      const result = await adapter.getOrdersByEmail('test@test.com');
      expect(result).toEqual([]);
    });
  });
});
