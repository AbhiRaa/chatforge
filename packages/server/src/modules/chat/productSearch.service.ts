import pino from 'pino';

import type { EmbeddingProvider } from '../../lib/embedding/types.js';
import type { VectorStore, VectorSearchResult } from '../../lib/vector-store.js';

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

/**
 * Parses a price string (e.g. "₹50", "₹1,200.50") into a number, or returns null.
 */
function parsePrice(text: string): number | null {
  const match = text.match(/[\d,]+\.?\d*/);
  if (!match) return null;
  const cleaned = match[0].replace(/,/g, '');
  const num = Number(cleaned);
  return Number.isNaN(num) ? null : num;
}

/**
 * Extracts structured product data from a vector search result.
 * The chunk content is a text blob from productToDocument() and metadata
 * contains { title, productId, contentHash, chunkIndex }.
 */
function parseProductFromChunk(result: VectorSearchResult): ProductSearchResult {
  const metadata = result.metadata;
  const content = result.content;

  // Name from metadata title, falling back to parsing from content
  const name =
    (metadata['title'] as string | undefined) ??
    extractField(content, 'Product') ??
    'Unknown Product';

  // Price from content
  const priceLine = extractField(content, 'Price');
  const price = priceLine ? parsePrice(priceLine) : null;

  // Description: prefer short description (Summary line), else Description line
  const description =
    extractField(content, 'Summary') ?? extractField(content, 'Description') ?? '';

  // Stock status from content
  const availabilityLine = extractField(content, 'Availability');
  const stockStatus = availabilityLine ? normalizeStockStatus(availabilityLine) : null;

  // Source URL from content
  const sourceUrl = extractField(content, 'Product URL') ?? null;

  // Product ID from metadata
  const id = (metadata['productId'] as string | undefined) ?? result.documentId;

  return {
    id,
    name,
    price,
    description,
    images: [], // Images are not stored in the text blob; the widget/frontend resolves them
    sourceUrl,
    score: result.score,
    stockStatus,
  };
}

function extractField(content: string, fieldName: string): string | undefined {
  const regex = new RegExp(`^${fieldName}:\\s*(.+)$`, 'm');
  const match = content.match(regex);
  return match?.[1]?.trim();
}

function normalizeStockStatus(status: string): string {
  const lower = status.toLowerCase();
  if (lower.includes('in stock')) return 'in_stock';
  if (lower.includes('out of stock')) return 'out_of_stock';
  if (lower.includes('backorder')) return 'on_backorder';
  return status;
}

/**
 * Deduplicates product results by product ID, keeping the highest-scoring entry.
 * Multiple chunks from the same product may appear in vector search results.
 */
function deduplicateByProductId(results: ProductSearchResult[]): ProductSearchResult[] {
  const seen = new Map<string, ProductSearchResult>();

  for (const result of results) {
    const existing = seen.get(result.id);
    if (!existing || result.score > existing.score) {
      seen.set(result.id, result);
    }
  }

  return Array.from(seen.values());
}

export class ProductSearchService {
  constructor(
    private readonly embeddingProvider: EmbeddingProvider,
    private readonly vectorStore: VectorStore,
  ) {}

  async searchProducts(
    tenantId: string,
    query: string,
    limit: number = 5,
  ): Promise<ProductSearchResult[]> {
    const embedding = await this.embeddingProvider.embed(query);

    // Fetch more than the limit to account for deduplication of multi-chunk products
    const topK = Math.min(limit * 3, 60);

    const results = await this.vectorStore.search({
      embedding,
      tenantId,
      topK,
    });

    // Filter to only PRODUCT-type chunks (metadata has productId from sync)
    const productResults = results.filter(
      (r) => r.metadata['productId'] != null,
    );

    // Telemetry: caller only invokes searchProducts when product intent is
    // detected, so an empty result means either the catalog is unsynced for
    // this query or the query text doesn't match any product embedding. Either
    // way it's a lead-capture silent-loss signal worth alerting on.
    if (productResults.length === 0) {
      logger.warn(
        { tenantId, query, retrievedChunks: results.length },
        'lead.catalog_miss: product intent detected but no product chunks matched',
      );
    }

    const parsed = productResults.map(parseProductFromChunk);
    const deduplicated = deduplicateByProductId(parsed);

    // Sort by score descending (should already be, but ensure after dedup)
    deduplicated.sort((a, b) => b.score - a.score);

    return deduplicated.slice(0, limit);
  }
}
