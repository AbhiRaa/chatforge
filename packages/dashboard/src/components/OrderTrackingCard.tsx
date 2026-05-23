import type { ReactElement } from 'react';

/**
 * Read-only admin render of the order-tracking card the visitor saw — order
 * summary + package-journey timeline. Mirrors the widget's
 * order-tracking-card.ts using the snapshot persisted in message
 * `metadata.orderTracking`. All values are pre-formatted server-side; this
 * only lays them out (dashboard tokens: bg-bg-elev, border-line, text-fg*).
 */
export interface DashboardOrderTracking {
  orderNumber: string;
  statusLabel: string;
  orderedDate: string;
  items: Array<{
    name: string;
    quantity: number;
    total: string;
    options?: Array<{ label: string; value: string }>;
  }>;
  totals: {
    itemsSubtotal: string;
    shipping: string;
    discount?: string;
    taxLines: Array<{ label: string; amount: string }>;
    orderTotal: string;
  };
  payment: { paid: boolean; label: string };
  shipment?: {
    carrier: string;
    trackingNumber?: string;
    status: string;
    estimatedDelivery?: string;
    events: Array<{ message: string; location?: string; timestamp?: string }>;
  };
}

function TotalRow({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}): ReactElement {
  return (
    <div
      className={`flex justify-between gap-3 ${
        strong ? 'text-[13px] font-semibold text-fg mt-1 pt-1.5 border-t border-line' : 'text-fg-muted'
      }`}
    >
      <span>{label}</span>
      <span className={strong ? '' : 'text-fg'}>{value}</span>
    </div>
  );
}

export function DashboardOrderTrackingCard({
  data,
}: {
  data: DashboardOrderTracking;
}): ReactElement {
  const { shipment } = data;
  return (
    <div className="mt-2 flex flex-col gap-2 max-w-[420px]">
      {/* Order summary */}
      <div className="rounded-md border border-line bg-bg-elev p-3.5 text-[12.5px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[14px] font-bold text-fg">Order #{data.orderNumber}</span>
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-bg-sunken text-fg-muted whitespace-nowrap">
            {data.statusLabel}
          </span>
        </div>
        <div className="text-[11.5px] text-fg-subtle mt-0.5">Ordered {data.orderedDate}</div>

        {data.items.length > 0 && (
          <div className="mt-2.5 pt-2.5 border-t border-line flex flex-col gap-1.5">
            {data.items.map((it, i) => (
              <div key={i}>
                <div className="flex justify-between gap-3 items-start text-fg">
                  <span className="break-words">
                    {it.quantity > 1 ? `${it.name}  ×${it.quantity}` : it.name}
                  </span>
                  <span className="font-semibold whitespace-nowrap">{it.total}</span>
                </div>
                {it.options?.map((o, j) => (
                  <div key={j} className="text-[11px] text-fg-subtle pl-2.5 break-words">
                    {o.label}: {o.value}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        <div className="mt-2.5 pt-2.5 border-t border-line flex flex-col gap-1">
          <TotalRow label="Items Subtotal" value={data.totals.itemsSubtotal} />
          {data.totals.discount && <TotalRow label="Discount" value={data.totals.discount} />}
          <TotalRow label="Shipping" value={data.totals.shipping} />
          {data.totals.taxLines.map((t, i) => (
            <TotalRow key={i} label={t.label} value={t.amount} />
          ))}
          <TotalRow label="Order Total" value={data.totals.orderTotal} strong />
        </div>

        <div
          className={`mt-2 text-[12px] ${
            data.payment.paid ? 'font-semibold text-[color:var(--success)]' : 'text-fg-muted'
          }`}
        >
          {data.payment.paid ? `✓ Paid · ${data.payment.label}` : data.payment.label}
        </div>
      </div>

      {/* Shipment journey */}
      {shipment && (
        <div className="rounded-md border border-line bg-bg-elev p-3.5 text-[12.5px]">
          <div className="flex items-center gap-2">
            <span aria-hidden className="text-[14px]">🚚</span>
            <span className="text-[13.5px] font-bold text-fg">{shipment.carrier}</span>
          </div>
          {(shipment.trackingNumber || shipment.estimatedDelivery) && (
            <div className="text-[11.5px] text-fg-subtle mt-0.5">
              {[
                shipment.trackingNumber ? `AWB ${shipment.trackingNumber}` : null,
                shipment.estimatedDelivery ? `ETA ${shipment.estimatedDelivery}` : null,
              ]
                .filter(Boolean)
                .join('  ·  ')}
            </div>
          )}

          {shipment.events.length > 0 ? (
            <div className="mt-3 flex flex-col">
              {shipment.events.map((e, i) => {
                const isCurrent = i === 0;
                const isLast = i === shipment.events.length - 1;
                return (
                  <div key={i} className="relative pl-5 pb-3 last:pb-0">
                    {!isLast && (
                      <span className="absolute left-[4px] top-[6px] bottom-0 w-px bg-line" aria-hidden />
                    )}
                    <span
                      className={`absolute left-0 top-[3px] w-2.5 h-2.5 rounded-full ${
                        isCurrent ? 'bg-[color:var(--accent)]' : 'bg-line'
                      }`}
                      aria-hidden
                    />
                    <div
                      className={`leading-tight ${
                        isCurrent ? 'font-semibold text-fg' : 'text-fg-muted'
                      }`}
                    >
                      {e.message}
                    </div>
                    {(e.location || e.timestamp) && (
                      <div className="text-[11px] text-fg-subtle mt-0.5">
                        {[e.location, e.timestamp].filter(Boolean).join('  ·  ')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="mt-2 text-[12.5px] font-semibold text-fg">{shipment.status}</div>
          )}
        </div>
      )}
    </div>
  );
}
