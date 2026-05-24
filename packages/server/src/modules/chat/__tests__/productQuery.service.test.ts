import type { PrismaClient } from '@prisma/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { executeProductQuery, getCatalogStat } from '../productQuery.service.js';
import type { ProductQueryPlan } from '../productQuery.classifier.js';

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
    findFirst: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
  };
};

function createMockDb(): MockDb {
  return {
    product: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
      count: vi.fn().mockResolvedValue(0),
    },
  };
}

function makeProductRow(overrides: Partial<MockProductRow> = {}): MockProductRow {
  return {
    id: 'internal-id',
    tenantId: 'tenant-1',
    externalId: 'prod-1',
    name: 'Test Stethoscope',
    slug: 'test-steth',
    sku: 'STETH-1',
    price: 5000,
    salePrice: null,
    stockStatus: 'instock',
    stockQuantity: 10,
    url: 'https://example.com/p/1',
    images: [],
    categories: ['stethoscope'],
    description: 'A test stethoscope',
    raw: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('executeProductQuery — TODO-262 Phase 2', () => {
  let mockDb: MockDb;

  beforeEach(() => {
    mockDb = createMockDb();
  });

  describe('tenant scoping', () => {
    it('every query shape includes { tenantId } in where clause', async () => {
      const plans: ProductQueryPlan[] = [
        { kind: 'price_above', priceMin: 5000 },
        { kind: 'price_below', priceMax: 5000 },
        { kind: 'price_between', priceMin: 1000, priceMax: 5000 },
        { kind: 'sort_desc', sortBy: 'price' },
        { kind: 'sort_asc', sortBy: 'price' },
        { kind: 'in_stock' },
      ];

      for (const plan of plans) {
        mockDb.product.findMany.mockClear();
        mockDb.product.count.mockClear();
        await executeProductQuery('tenant-x', plan, 5, mockDb as unknown as PrismaClient);
        const findArgs = mockDb.product.findMany.mock.calls[0]![0];
        expect(findArgs.where.tenantId).toBe('tenant-x');
        const countArgs = mockDb.product.count.mock.calls[0]![0];
        expect(countArgs.where.tenantId).toBe('tenant-x');
      }
    });
  });

  describe('price_above', () => {
    it('builds where with price gt priceMin and orderBy price asc', async () => {
      mockDb.product.findMany.mockResolvedValue([
        makeProductRow({ name: 'Cardio IV', price: 25000 }),
      ]);
      mockDb.product.count.mockResolvedValue(3);

      const result = await executeProductQuery(
        'tenant-1',
        { kind: 'price_above', priceMin: 20000, categoryHint: 'stethoscope' },
        5,
        mockDb as unknown as PrismaClient,
      );

      const args = mockDb.product.findMany.mock.calls[0]![0];
      expect(args.where).toMatchObject({
        tenantId: 'tenant-1',
        price: { gt: 20000 },
      });
      // categoryHint expands to an OR over categories[has], name[contains],
      // description[contains] so titlecase WooCommerce taxonomies still
      // resolve to the right rows. See buildCategoryMatchClause docstring.
      expect(args.where.OR).toEqual(
        expect.arrayContaining([
          { categories: { has: 'stethoscope' } },
          { name: { contains: 'stethoscope', mode: 'insensitive' } },
          { description: { contains: 'stethoscope', mode: 'insensitive' } },
        ]),
      );
      expect(args.orderBy).toEqual({ price: 'asc' });
      expect(args.take).toBe(5);
      expect(result.totalCount).toBe(3);
      expect(result.products[0]).toMatchObject({
        id: 'prod-1',
        name: 'Cardio IV',
        price: 25000,
      });
    });

    it('TODO-OOS-DEFAULT-FILTER: defaults to in_stock filter without opts', async () => {
      await executeProductQuery(
        'tenant-1',
        { kind: 'price_above', priceMin: 5000 },
        5,
        mockDb as unknown as PrismaClient,
      );
      const args = mockDb.product.findMany.mock.calls[0]![0];
      // The pre-hotfix default returned OOS rows. Now the default
      // is in-stock-only. Underscored value matches actual sync data
      // ('in_stock'); the pre-hotfix code used 'instock' (no
      // underscore) which never matched anything — latent bug.
      expect(args.where).toMatchObject({ stockStatus: 'in_stock' });
    });

    it('TODO-OOS-DEFAULT-FILTER: includeOutOfStock=true drops the stockStatus filter', async () => {
      await executeProductQuery(
        'tenant-1',
        { kind: 'price_above', priceMin: 5000 },
        5,
        mockDb as unknown as PrismaClient,
        { includeOutOfStock: true },
      );
      const args = mockDb.product.findMany.mock.calls[0]![0];
      expect(args.where.stockStatus).toBeUndefined();
    });
  });

  describe('price_below', () => {
    it('builds where with price lt priceMax and orderBy price desc', async () => {
      await executeProductQuery(
        'tenant-1',
        { kind: 'price_below', priceMax: 5000, categoryHint: 'thermometer' },
        5,
        mockDb as unknown as PrismaClient,
      );
      const args = mockDb.product.findMany.mock.calls[0]![0];
      expect(args.where).toMatchObject({
        tenantId: 'tenant-1',
        price: { lt: 5000 },
      });
      expect(args.where.OR).toEqual(
        expect.arrayContaining([{ categories: { has: 'thermometer' } }]),
      );
      expect(args.orderBy).toEqual({ price: 'desc' });
    });
  });

  describe('price_between', () => {
    it('builds where with price gte/lte and orderBy price asc', async () => {
      await executeProductQuery(
        'tenant-1',
        { kind: 'price_between', priceMin: 5000, priceMax: 20000 },
        5,
        mockDb as unknown as PrismaClient,
      );
      const args = mockDb.product.findMany.mock.calls[0]![0];
      expect(args.where).toMatchObject({
        tenantId: 'tenant-1',
        price: { gte: 5000, lte: 20000 },
      });
      expect(args.orderBy).toEqual({ price: 'asc' });
    });
  });

  describe('sort_desc', () => {
    it('orders by price desc when sortBy=price', async () => {
      await executeProductQuery(
        'tenant-1',
        { kind: 'sort_desc', sortBy: 'price', categoryHint: 'stethoscope' },
        5,
        mockDb as unknown as PrismaClient,
      );
      const args = mockDb.product.findMany.mock.calls[0]![0];
      expect(args.orderBy).toEqual({ price: 'desc' });
      expect(args.where.OR).toEqual(
        expect.arrayContaining([{ categories: { has: 'stethoscope' } }]),
      );
    });

    it('orders by salePrice desc when sortBy=sale_price', async () => {
      await executeProductQuery(
        'tenant-1',
        { kind: 'sort_desc', sortBy: 'sale_price' },
        5,
        mockDb as unknown as PrismaClient,
      );
      const args = mockDb.product.findMany.mock.calls[0]![0];
      expect(args.orderBy).toEqual({ salePrice: 'desc' });
    });
  });

  describe('sort_asc', () => {
    it('orders by price asc', async () => {
      await executeProductQuery(
        'tenant-1',
        { kind: 'sort_asc', sortBy: 'price' },
        5,
        mockDb as unknown as PrismaClient,
      );
      const args = mockDb.product.findMany.mock.calls[0]![0];
      expect(args.orderBy).toEqual({ price: 'asc' });
    });
  });

  describe('in_stock', () => {
    it('filters by stockStatus=in_stock (always; ignores includeOutOfStock for this kind)', async () => {
      await executeProductQuery(
        'tenant-1',
        { kind: 'in_stock', categoryHint: 'oximeter' },
        5,
        mockDb as unknown as PrismaClient,
        // Even with includeOutOfStock=true, kind='in_stock' is
        // explicit visitor intent that overrides the override.
        { includeOutOfStock: true },
      );
      const args = mockDb.product.findMany.mock.calls[0]![0];
      expect(args.where).toMatchObject({
        tenantId: 'tenant-1',
        stockStatus: 'in_stock',
      });
      expect(args.where.OR).toEqual(
        expect.arrayContaining([{ categories: { has: 'oximeter' } }]),
      );
    });
  });

  describe('result mapping', () => {
    it('coerces Decimal price to number and pulls public-facing fields only', async () => {
      mockDb.product.findMany.mockResolvedValue([
        makeProductRow({
          externalId: 'prod-99',
          name: 'Premium Cardio',
          // Prisma's Decimal type is often serialized as string
          price: '17999.50' as unknown as number,
          url: 'https://example.com/p/99',
          images: ['https://cdn/img.jpg'],
          stockStatus: 'instock',
          description: 'Cardiology IV variant',
        }),
      ]);
      mockDb.product.count.mockResolvedValue(1);

      const { products } = await executeProductQuery(
        'tenant-1',
        { kind: 'sort_desc', sortBy: 'price' },
        5,
        mockDb as unknown as PrismaClient,
      );

      expect(products[0]).toEqual({
        id: 'prod-99',
        name: 'Premium Cardio',
        price: 17999.5,
        description: 'Cardiology IV variant',
        images: ['https://cdn/img.jpg'],
        sourceUrl: 'https://example.com/p/99',
        stockStatus: 'instock',
        score: 1,
      });
    });
  });
});

describe('getCatalogStat — TODO-262 Phase 2', () => {
  let mockDb: MockDb;

  beforeEach(() => {
    mockDb = createMockDb();
  });

  it('returns highest-priced product for max_price', async () => {
    mockDb.product.findFirst.mockResolvedValue(
      makeProductRow({ name: 'Top Cardio', price: 17768 }),
    );

    const stat = await getCatalogStat(
      'tenant-1',
      { kind: 'max_price', categoryHint: 'stethoscope' },
      mockDb as unknown as PrismaClient,
    );

    const args = mockDb.product.findFirst.mock.calls[0]![0];
    expect(args.where).toMatchObject({
      tenantId: 'tenant-1',
      price: { not: null },
    });
    expect(args.where.OR).toEqual(
      expect.arrayContaining([{ categories: { has: 'stethoscope' } }]),
    );
    expect(args.orderBy).toEqual({ price: 'desc' });
    expect(stat.price).toBe(17768);
    expect(stat.topProduct?.name).toBe('Top Cardio');
  });

  it('returns lowest-priced product for min_price', async () => {
    mockDb.product.findFirst.mockResolvedValue(
      makeProductRow({ name: 'Budget Steth', price: 999 }),
    );

    const stat = await getCatalogStat(
      'tenant-1',
      { kind: 'min_price' },
      mockDb as unknown as PrismaClient,
    );

    const args = mockDb.product.findFirst.mock.calls[0]![0];
    expect(args.orderBy).toEqual({ price: 'asc' });
    expect(stat.price).toBe(999);
  });

  it('returns null sentinel when catalog has no priced rows', async () => {
    mockDb.product.findFirst.mockResolvedValue(null);
    const stat = await getCatalogStat(
      'tenant-1',
      { kind: 'max_price' },
      mockDb as unknown as PrismaClient,
    );
    expect(stat).toEqual({ topProduct: null, price: null });
  });
});
