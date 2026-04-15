import { createHash } from 'node:crypto';
import pino from 'pino';
import { Prisma } from '@prisma/client';
import type { Product } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { KnowledgeService } from '../knowledge/knowledge.service.js';
import { WooCommerceAdapter, type WooCommerceConfig } from './woocommerce.adapter.js';
import type { SyncResult } from './platform.adapter.js';

const logger = pino({ name: 'sync-service' });

export class SyncService {
  private readonly knowledgeService: KnowledgeService;

  constructor() {
    this.knowledgeService = new KnowledgeService();
  }

  async syncProducts(tenantId: string, config: WooCommerceConfig): Promise<SyncResult> {
    const adapter = new WooCommerceAdapter(config);
    const db = getDatabase();

    const products = await adapter.getAllProducts();

    const existingDocs: Array<{ id: string; sourceId: string | null; metadata: unknown }> =
      await db.knowledgeDocument.findMany({
        where: { tenantId, type: 'PRODUCT' },
        select: { id: true, sourceId: true, metadata: true },
      });

    const existingBySourceId = new Map(
      existingDocs.map((doc) => [doc.sourceId, doc] as const),
    );

    const seenSourceIds = new Set<string>();
    let created = 0;
    let updated = 0;
    let deleted = 0;

    for (const product of products) {
      const sourceId = product.sourceId;
      seenSourceIds.add(sourceId);

      try {
        const content = productToDocument(product);
        const contentHash = hashContent(content);
        const existing = existingBySourceId.get(sourceId);

        if (!existing) {
          await this.knowledgeService.ingest(tenantId, {
            title: product.name,
            content,
            type: 'PRODUCT',
            sourceId,
            sourceUrl: product.sourceUrl,
            metadata: { contentHash, productId: sourceId },
          });
          created++;
        } else {
          const existingHash = (existing.metadata as Record<string, unknown>)?.['contentHash'];
          if (existingHash !== contentHash) {
            await this.knowledgeService.deleteDocument(tenantId, existing.id);
            await this.knowledgeService.ingest(tenantId, {
              title: product.name,
              content,
              type: 'PRODUCT',
              sourceId,
              sourceUrl: product.sourceUrl,
              metadata: { contentHash, productId: sourceId },
            });
            updated++;
          }
        }

        // Upsert structured product row alongside knowledge doc. Structured
        // fields (price, stock, etc.) must flow from this authoritative table
        // rather than being reparsed out of chunk text downstream.
        await upsertProductRow(tenantId, product);
      } catch (error) {
        logger.error(
          { tenantId, sourceId, productName: product.name, error },
          'Failed to sync product — continuing with remaining products',
        );
      }
    }

    for (const doc of existingDocs) {
      if (doc.sourceId && !seenSourceIds.has(doc.sourceId)) {
        try {
          await this.knowledgeService.deleteDocument(tenantId, doc.id);
          // Also remove the structured products row for this external id.
          await db.product.deleteMany({
            where: { tenantId, externalId: doc.sourceId },
          });
          deleted++;
        } catch (error) {
          logger.error(
            { tenantId, docId: doc.id, sourceId: doc.sourceId, error },
            'Failed to delete product — continuing',
          );
        }
      }
    }

    return { created, updated, deleted };
  }
}

/**
 * Upserts a row in the `products` table for the given core Product.
 * Exported for reuse by backfill scripts.
 */
export async function upsertProductRow(tenantId: string, product: Product): Promise<void> {
  const db = getDatabase();
  const data = coreProductToProductRow(product);

  await db.product.upsert({
    where: { tenantId_externalId: { tenantId, externalId: product.sourceId } },
    create: {
      tenantId,
      externalId: product.sourceId,
      ...data,
    },
    update: data,
  });
}

function coreProductToProductRow(product: Product) {
  const salePrice = product.onSale
    ? (product.salePrice ?? product.price)
    : null;

  return {
    name: product.name,
    slug: product.slug || null,
    sku: product.sku || null,
    price: product.price != null ? String(product.price) : null,
    salePrice: salePrice != null ? String(salePrice) : null,
    stockStatus: product.stockStatus ?? null,
    stockQuantity: product.stockQuantity ?? null,
    url: product.sourceUrl ?? null,
    images: product.images.map((i) => i.url),
    categories: product.categories.map((c) => c.name),
    description: product.shortDescription || product.description || null,
    raw: product as unknown as Prisma.InputJsonValue,
  };
}

export function productToDocument(product: Product): string {
  const lines: string[] = [
    `Product: ${product.name}`,
    product.shortDescription ? `Summary: ${product.shortDescription}` : '',
    product.description ? `Description: ${product.description}` : '',
    `SKU: ${product.sku || 'N/A'}`,
    `Price: ₹${product.price}`,
  ];

  if (product.onSale && product.regularPrice) {
    lines.push(`Regular Price: ₹${product.regularPrice}`);
    lines.push(`Sale Price: ₹${product.salePrice ?? product.price}`);
  }

  lines.push(`Availability: ${formatStockStatus(product.stockStatus)}`);

  if (product.stockQuantity != null) {
    lines.push(`Stock Quantity: ${product.stockQuantity}`);
  }

  if (product.categories.length > 0) {
    lines.push(`Categories: ${product.categories.map((c) => c.name).join(', ')}`);
  }

  if (Object.keys(product.attributes).length > 0) {
    const attrLines = Object.entries(product.attributes).map(
      ([key, val]) => `  ${key}: ${Array.isArray(val) ? val.join(', ') : val}`,
    );
    lines.push('Specifications:', ...attrLines);
  }

  if (product.variants.length > 0) {
    lines.push(`Variants (${product.variants.length}):`);
    for (const variant of product.variants) {
      const attrs = Object.entries(variant.attributes)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
      lines.push(`  - ${attrs} — ₹${variant.price} (${formatStockStatus(variant.stockStatus)})`);
    }
  }

  if (product.weight) {
    lines.push(`Weight: ${product.weight}`);
  }

  if (product.sourceUrl) {
    lines.push(`Product URL: ${product.sourceUrl}`);
  }

  return lines.filter(Boolean).join('\n');
}

function formatStockStatus(status: string): string {
  switch (status) {
    case 'in_stock':
      return 'In Stock';
    case 'out_of_stock':
      return 'Out of Stock';
    case 'on_backorder':
      return 'Available on Backorder';
    default:
      return status;
  }
}

export function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}
