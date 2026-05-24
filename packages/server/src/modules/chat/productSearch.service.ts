import type { PrismaClient } from '@prisma/client';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import type { EmbeddingProvider } from '../../lib/embedding/types.js';
import type { VectorStore } from '../../lib/vector-store.js';
import { leadCatalogMissTotal } from '../../middleware/metrics.js';

const logger = pino({ name: 'product-search' });

export interface ProductSearchResult {
  id: string;
  name: string;
  price: number | null;
  description: string;
  images: string[];
  sourceUrl: string | null;
  score: number;
  stockStatus: string | null;
}

export class ProductSearchService {
  private readonly db: PrismaClient;

  constructor(
    private readonly embeddingProvider: EmbeddingProvider,
    private readonly vectorStore: VectorStore,
    db?: PrismaClient,
  ) {
    this.db = db ?? getDatabase();
  }

  /**
   * @param options.includeOutOfStock TODO-OOS-DEFAULT-FILTER —
   *   when false (default), the products findMany filters
   *   `stockStatus: 'in_stock'`. Set to true for explicit
   *   "show me everything" intent.
   */
  async searchProducts(
    tenantId: string,
    query: string,
    limit: number = 5,
    options: { includeOutOfStock?: boolean } = {},
  ): Promise<ProductSearchResult[]> {
    const embedding = await this.embeddingProvider.embed(query);

    // Fetch more than the limit; multiple chunks per product collapse to one
    // product row, so we need headroom in the vector search.
    const topK = Math.min(limit * 3, 60);

    const results = await this.vectorStore.search({
      embedding,
      tenantId,
      topK,
    });

    // Filter to chunks that reference a product (metadata.productId set during sync).
    const productChunks = results.filter((r) => r.metadata['productId'] != null);

    if (productChunks.length === 0) {
      try {
        leadCatalogMissTotal.inc({ tenant_id: tenantId });
      } catch {
        // metrics should never crash the search path
      }
      logger.warn(
        { tenantId, query, retrievedChunks: results.length },
        'lead.catalog_miss: product intent detected but no product chunks matched',
      );
      return [];
    }

    // Build map externalId -> best score across all chunks for that product.
    const bestScoreByExternalId = new Map<string, number>();
    for (const chunk of productChunks) {
      const externalId = chunk.metadata['productId'] as string;
      const prev = bestScoreByExternalId.get(externalId);
      if (prev === undefined || chunk.score > prev) {
        bestScoreByExternalId.set(externalId, chunk.score);
      }
    }

    const externalIds = [...bestScoreByExternalId.keys()];

    // Authoritative source for structured fields: the `products` table.
    // TODO-OOS-DEFAULT-FILTER — exclude OOS rows by default. The
    // vector search may have surfaced OOS candidates by name/
    // description match; we drop them here unless the caller
    // opts in. Tests for this filter live in productSearch.service.test.ts.
    const productRows = await this.db.product.findMany({
      where: {
        tenantId,
        externalId: { in: externalIds },
        ...(options.includeOutOfStock ? {} : { stockStatus: 'in_stock' }),
      },
    });
    const productByExternalId = new Map(productRows.map((p) => [p.externalId, p]));

    const merged: ProductSearchResult[] = [];
    for (const externalId of externalIds) {
      const product = productByExternalId.get(externalId);
      if (!product) {
        logger.warn(
          { tenantId, externalId },
          'product.stale_chunk: chunk references product not in catalog',
        );
        continue;
      }
      const score = bestScoreByExternalId.get(externalId) ?? 0;
      merged.push({
        id: product.externalId,
        name: product.name,
        price: product.price != null ? Number(product.price) : null,
        description: product.description ?? '',
        images: product.images,
        sourceUrl: product.url ?? null,
        score,
        stockStatus: product.stockStatus ?? null,
      });
    }

    merged.sort((a, b) => b.score - a.score);
    return merged.slice(0, limit);
  }
}
