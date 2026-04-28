/**
 * TODO-262 Phase 2 — structured product query executor.
 *
 * Translates a `ProductQueryPlan` (from productQuery.classifier) into
 * a tenant-scoped Prisma findMany against the canonical `products`
 * table. Sort + filter happen at the database, not in-memory and not
 * by embedding similarity. Powered by the (tenant_id, price)
 * compound index added in commit 2.
 *
 * Output shape `ProductQueryResult` mirrors the public-facing fields
 * of `ProductSearchResult` from productSearch.service so the existing
 * SSE products chunk + product card rendering work unchanged.
 *
 * `getCatalogStat` is the empty-result fallback helper: when a
 * "stethoscope above ₹100000" query returns no rows, the response
 * formatter calls this to source a falsifiable tail like "Our most
 * expensive in this category is ₹17,768."
 */

import type { Prisma, PrismaClient, Product } from '@prisma/client';

import { getDatabase } from '../../config/database.js';
import type { ProductQueryPlan } from './productQuery.classifier.js';

export interface ProductQueryResult {
  id: string;
  name: string;
  price: number | null;
  description: string;
  images: string[];
  sourceUrl: string | null;
  stockStatus: string | null;
  score: number;
}

export interface ProductQueryExecutionResult {
  products: ProductQueryResult[];
  totalCount: number;
}

function toResult(product: Product): ProductQueryResult {
  return {
    id: product.externalId,
    name: product.name,
    price: product.price != null ? Number(product.price) : null,
    description: product.description ?? '',
    images: product.images,
    sourceUrl: product.url ?? null,
    stockStatus: product.stockStatus ?? null,
    // Score is a placeholder for downstream rendering parity with the
    // RAG-driven ProductSearchResult shape. Structured queries rank by
    // price, not similarity, so 1.0 conveys "exact filter match".
    score: 1,
  };
}

/**
 * Match `categoryHint` against either:
 *  - exact lowercase array entry in `categories` (sync may eventually
 *    populate normalized tags), OR
 *  - case-insensitive substring of `name` or `description`.
 *
 * Real-world WooCommerce categories are titlecase and prefixed
 * ("3M Littmann Stethoscope", not "stethoscope"). A pure
 * `categories: { has: 'stethoscope' }` filter returns zero rows on
 * the surgicalshoppe catalog. The OR over name/description recovers
 * the obvious matches without requiring a one-shot category-tagging
 * sync.
 */
function buildCategoryMatchClause(categoryHint: string): Prisma.ProductWhereInput {
  return {
    OR: [
      { categories: { has: categoryHint } },
      { name: { contains: categoryHint, mode: 'insensitive' } },
      { description: { contains: categoryHint, mode: 'insensitive' } },
    ],
  };
}

/**
 * TODO-OOS-DEFAULT-FILTER — apply stockStatus='in_stock' to the
 * where clause when the caller has not opted into OOS results.
 * The pre-hotfix code passed an unused `inStockOnly` flag and used
 * the WC-native string 'instock' (no underscore), which never
 * matched the synced data ('in_stock'). Fixing both at once.
 */
const STOCK_IN = 'in_stock' as const;

function buildBaseWhere(
  tenantId: string,
  categoryHint: string | undefined,
  includeOutOfStock: boolean,
): Prisma.ProductWhereInput {
  const where: Prisma.ProductWhereInput = { tenantId };
  if (categoryHint) {
    Object.assign(where, buildCategoryMatchClause(categoryHint));
  }
  if (!includeOutOfStock) {
    where.stockStatus = STOCK_IN;
  }
  return where;
}

/**
 * Execute a `ProductQueryPlan` against the products table for a
 * specific tenant. Returns up to `limit` rows and the unfiltered
 * total count so the response formatter can say "Showing N of total".
 *
 * @param options.includeOutOfStock TODO-OOS-DEFAULT-FILTER —
 *   default false. When false, every plan kind filters
 *   `stockStatus: 'in_stock'`. Set true for explicit "show me
 *   everything" intent (not currently surfaced by the classifier;
 *   reserved for future "show me all stethoscopes" extension).
 *   `plan.inStockOnly` is now informational (counts as a filter
 *   signal in the classifier's cap-of-2) and does not change the
 *   query — in-stock is the default.
 */
export async function executeProductQuery(
  tenantId: string,
  plan: ProductQueryPlan,
  limit = 5,
  db: PrismaClient = getDatabase(),
  options: { includeOutOfStock?: boolean } = {},
): Promise<ProductQueryExecutionResult> {
  const includeOutOfStock = options.includeOutOfStock === true;

  switch (plan.kind) {
    case 'price_above': {
      const where: Prisma.ProductWhereInput = {
        ...buildBaseWhere(tenantId, plan.categoryHint, includeOutOfStock),
        price: { gt: plan.priceMin },
      };
      const [rows, total] = await Promise.all([
        db.product.findMany({ where, orderBy: { price: 'asc' }, take: limit }),
        db.product.count({ where }),
      ]);
      return { products: rows.map(toResult), totalCount: total };
    }
    case 'price_below': {
      const where: Prisma.ProductWhereInput = {
        ...buildBaseWhere(tenantId, plan.categoryHint, includeOutOfStock),
        price: { lt: plan.priceMax },
      };
      const [rows, total] = await Promise.all([
        db.product.findMany({ where, orderBy: { price: 'desc' }, take: limit }),
        db.product.count({ where }),
      ]);
      return { products: rows.map(toResult), totalCount: total };
    }
    case 'price_between': {
      const where: Prisma.ProductWhereInput = {
        ...buildBaseWhere(tenantId, plan.categoryHint, includeOutOfStock),
        price: { gte: plan.priceMin, lte: plan.priceMax },
      };
      const [rows, total] = await Promise.all([
        db.product.findMany({ where, orderBy: { price: 'asc' }, take: limit }),
        db.product.count({ where }),
      ]);
      return { products: rows.map(toResult), totalCount: total };
    }
    case 'sort_desc': {
      const where = buildBaseWhere(tenantId, plan.categoryHint, includeOutOfStock);
      const orderBy: Prisma.ProductOrderByWithRelationInput =
        plan.sortBy === 'sale_price' ? { salePrice: 'desc' } : { price: 'desc' };
      const [rows, total] = await Promise.all([
        db.product.findMany({ where, orderBy, take: limit }),
        db.product.count({ where }),
      ]);
      return { products: rows.map(toResult), totalCount: total };
    }
    case 'sort_asc': {
      const where = buildBaseWhere(tenantId, plan.categoryHint, includeOutOfStock);
      const orderBy: Prisma.ProductOrderByWithRelationInput =
        plan.sortBy === 'sale_price' ? { salePrice: 'asc' } : { price: 'asc' };
      const [rows, total] = await Promise.all([
        db.product.findMany({ where, orderBy, take: limit }),
        db.product.count({ where }),
      ]);
      return { products: rows.map(toResult), totalCount: total };
    }
    case 'in_stock': {
      // 'in_stock' kind always filters in_stock regardless of opts.
      const where = buildBaseWhere(tenantId, plan.categoryHint, false);
      const [rows, total] = await Promise.all([
        db.product.findMany({ where, orderBy: { name: 'asc' }, take: limit }),
        db.product.count({ where }),
      ]);
      return { products: rows.map(toResult), totalCount: total };
    }
  }
}

/**
 * Empty-result fallback helper. Pulls the single highest- or
 * lowest-priced product in the supplied (optional) category so the
 * formatter can produce a falsifiable claim like "Our most expensive
 * stethoscope is ₹17,768." rather than the LLM-style "we don't have
 * any" non-answer.
 */
export async function getCatalogStat(
  tenantId: string,
  query: { kind: 'max_price' | 'min_price'; categoryHint?: string },
  db: PrismaClient = getDatabase(),
): Promise<{ topProduct: Product | null; price: number | null }> {
  const where: Prisma.ProductWhereInput = { tenantId, price: { not: null } };
  if (query.categoryHint) {
    Object.assign(where, buildCategoryMatchClause(query.categoryHint));
  }
  const orderBy: Prisma.ProductOrderByWithRelationInput =
    query.kind === 'max_price' ? { price: 'desc' } : { price: 'asc' };

  const product = await db.product.findFirst({ where, orderBy });
  if (!product) return { topProduct: null, price: null };
  return {
    topProduct: product,
    price: product.price != null ? Number(product.price) : null,
  };
}
