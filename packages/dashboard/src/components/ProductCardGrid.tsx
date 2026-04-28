import type { ReactElement } from 'react';

/**
 * TODO-DASHBOARD-CONVERSATION-CARDS — admin-side product card grid.
 *
 * Rendered below assistant messages whose `metadata.products` snapshot
 * was written by the chat service (TODO-DASHBOARD-CONVERSATION-CARDS
 * commit 6). Mirrors the visitor widget's `cf-product-card` visual but
 * is read-only — no View Details, no Add to Cart. The admin is
 * reviewing context, not transacting on the visitor's behalf.
 *
 * Tenant-agnostic: takes products as props, no tenant assumptions.
 * Price renders as the already-string-formatted value the snapshot
 * stored — this matches what the visitor saw and avoids the
 * dashboard re-implementing locale/currency rules independently.
 * (Existing widget formatPrice ₹/en-IN coupling stays under
 * TODO-MULTI-TENANT-HARDENING; the dashboard follows whatever the
 * visitor saw.)
 */

export interface DashboardProductCard {
  id: string;
  name: string;
  price: string | null;
  description?: string;
  image: string | null;
  url: string;
  sourceUrl?: string;
  stockStatus: string | null;
}

const STOCK_LABEL: Record<string, string> = {
  in_stock: 'In Stock',
  out_of_stock: 'Out of Stock',
  on_backorder: 'Backorder',
};

const STOCK_TONE: Record<string, string> = {
  in_stock: 'bg-bg-sunken text-fg',
  out_of_stock: 'bg-bg-sunken text-fg-muted',
  on_backorder: 'bg-bg-sunken text-fg-muted',
};

function StockBadge({ status }: { status: string | null }): ReactElement | null {
  if (!status) return null;
  const label = STOCK_LABEL[status];
  if (!label) return null;
  const tone = STOCK_TONE[status] ?? 'bg-bg-sunken text-fg-muted';
  return (
    <span
      className={`text-[10.5px] mono uppercase tracking-wider px-1.5 py-0.5 rounded border border-line ${tone}`}
    >
      {label}
    </span>
  );
}

function DashboardProductCardItem({
  product,
}: {
  product: DashboardProductCard;
}): ReactElement {
  return (
    <div className="dashboard-product-card flex flex-col gap-2 p-3 rounded-md border border-line bg-bg-elev w-[180px] shrink-0">
      {product.image ? (
        // eslint-disable-next-line jsx-a11y/alt-text
        <img
          src={product.image}
          alt={product.name}
          loading="lazy"
          className="w-full h-[100px] object-contain rounded bg-bg-sunken"
        />
      ) : (
        <div
          aria-hidden
          className="w-full h-[100px] rounded bg-bg-sunken grid place-items-center text-fg-subtle text-[20px]"
        >
          ◻
        </div>
      )}
      <div
        className="text-[12.5px] font-medium text-fg leading-snug line-clamp-2"
        title={product.name}
      >
        {product.name}
      </div>
      {product.price !== null && product.price !== '' && (
        <div className="text-[12px] mono text-fg-muted">{product.price}</div>
      )}
      <StockBadge status={product.stockStatus} />
    </div>
  );
}

export function DashboardProductCardGrid({
  products,
}: {
  products: DashboardProductCard[];
}): ReactElement | null {
  if (!products || products.length === 0) return null;
  return (
    <div className="dashboard-product-grid mt-2 flex gap-2 overflow-x-auto pb-1">
      {products.map((p) => (
        <DashboardProductCardItem key={p.id} product={p} />
      ))}
    </div>
  );
}
