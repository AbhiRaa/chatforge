import type { Product, Category, Order, PaginatedResult } from '@chatforge/core';
import { getDatabase } from '../../config/database.js';
import type { PlatformAdapter } from './platform.adapter.js';

export interface CustomPlatformConfig {
  tenantId: string;
}

export class CustomAdapter implements PlatformAdapter {
  constructor(private readonly config: CustomPlatformConfig) {}

  async getProducts(page: number, perPage: number): Promise<PaginatedResult<Product>> {
    const db = getDatabase();
    const skip = (page - 1) * perPage;

    const [docs, total] = await Promise.all([
      db.knowledgeDocument.findMany({
        where: { tenantId: this.config.tenantId, type: 'PRODUCT' },
        skip,
        take: perPage,
        orderBy: { createdAt: 'desc' },
      }),
      db.knowledgeDocument.count({
        where: { tenantId: this.config.tenantId, type: 'PRODUCT' },
      }),
    ]);

    return {
      items: docs.map((doc) => this.docToProduct(doc)),
      total,
      page,
      perPage,
      totalPages: Math.ceil(total / perPage),
    };
  }

  async getProduct(id: string): Promise<Product> {
    const db = getDatabase();

    const doc = await db.knowledgeDocument.findFirst({
      where: { tenantId: this.config.tenantId, type: 'PRODUCT', sourceId: id },
    });

    if (!doc) {
      const error = new Error('Product not found');
      (error as Error & { statusCode?: number }).statusCode = 404;
      throw error;
    }

    return this.docToProduct(doc);
  }

  async searchProducts(query: string): Promise<Product[]> {
    const db = getDatabase();

    const docs = await db.knowledgeDocument.findMany({
      where: {
        tenantId: this.config.tenantId,
        type: 'PRODUCT',
        OR: [
          { title: { contains: query, mode: 'insensitive' } },
          { content: { contains: query, mode: 'insensitive' } },
        ],
      },
      take: 10,
    });

    return docs.map((doc) => this.docToProduct(doc));
  }

  async getCategories(): Promise<Category[]> {
    return [];
  }

  async getOrder(_orderId: string): Promise<Order | null> {
    return null;
  }

  async getOrdersByEmail(_email: string): Promise<Order[]> {
    return [];
  }

  private docToProduct(doc: {
    id: string;
    sourceId: string | null;
    title: string;
    content: string;
    sourceUrl: string | null;
    metadata: unknown;
  }): Product {
    const meta = (doc.metadata ?? {}) as Record<string, unknown>;
    return {
      id: doc.id,
      sourceId: doc.sourceId ?? doc.id,
      name: doc.title,
      slug: doc.title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      description: doc.content,
      shortDescription: (meta['shortDescription'] as string) ?? '',
      sku: (meta['sku'] as string) ?? '',
      price: Number(meta['price'] ?? 0),
      regularPrice: meta['regularPrice'] ? Number(meta['regularPrice']) : undefined,
      salePrice: meta['salePrice'] ? Number(meta['salePrice']) : undefined,
      priceHtml: '',
      onSale: false,
      stockStatus: 'in_stock',
      stockQuantity: null,
      categories: [],
      images: [],
      attributes: {},
      variants: [],
      type: 'simple',
      weight: '',
      dimensions: { length: '', width: '', height: '' },
      metadata: {},
      sourceUrl: doc.sourceUrl ?? undefined,
    };
  }
}
