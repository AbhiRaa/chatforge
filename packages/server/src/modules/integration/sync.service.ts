import { createHash } from 'node:crypto';
import type { Product } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { KnowledgeService } from '../knowledge/knowledge.service.js';
import { WooCommerceAdapter, type WooCommerceConfig } from './woocommerce.adapter.js';
import type { SyncResult } from './platform.adapter.js';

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
    }

    for (const doc of existingDocs) {
      if (doc.sourceId && !seenSourceIds.has(doc.sourceId)) {
        await this.knowledgeService.deleteDocument(tenantId, doc.id);
        deleted++;
      }
    }

    return { created, updated, deleted };
  }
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
