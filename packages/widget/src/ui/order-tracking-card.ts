import type { OrderTrackingCard } from '../types';

import { ICON_TRUCK } from './icons';

/**
 * Rich order-tracking renderer: an order-summary card + (when a shipment
 * exists) a vertical package-journey timeline of every courier scan event.
 * All values are pre-formatted server-side; we only lay them out. Built with
 * createElement + textContent (no innerHTML for data) — the only innerHTML is
 * the trusted inline truck SVG constant.
 */
export function createOrderTrackingCard(
  data: OrderTrackingCard,
  primaryColor: string,
): { element: HTMLElement } {
  const root = document.createElement('div');
  root.className = 'cf-order-track';

  root.appendChild(buildOrderCard(data, primaryColor));
  if (data.shipment) {
    root.appendChild(buildShipmentCard(data.shipment, primaryColor));
  }

  return { element: root };
}

function buildOrderCard(data: OrderTrackingCard, primaryColor: string): HTMLElement {
  const card = document.createElement('div');
  card.className = 'cf-order-card';

  const head = document.createElement('div');
  head.className = 'cf-order-head';
  const num = document.createElement('span');
  num.className = 'cf-order-num';
  num.textContent = `Order #${data.orderNumber}`;
  const status = document.createElement('span');
  status.className = 'cf-order-status';
  status.textContent = data.statusLabel;
  status.style.color = primaryColor;
  head.appendChild(num);
  head.appendChild(status);
  card.appendChild(head);

  const date = document.createElement('div');
  date.className = 'cf-order-date';
  date.textContent = `Ordered ${data.orderedDate}`;
  card.appendChild(date);

  if (data.items.length > 0) {
    const items = document.createElement('div');
    items.className = 'cf-order-items';
    for (const it of data.items) {
      const item = document.createElement('div');
      item.className = 'cf-order-item';

      const row = document.createElement('div');
      row.className = 'cf-order-item-row';
      const name = document.createElement('span');
      name.className = 'cf-order-item-name';
      name.textContent = it.quantity > 1 ? `${it.name}  ×${it.quantity}` : it.name;
      const amt = document.createElement('span');
      amt.className = 'cf-order-item-amt';
      amt.textContent = it.total;
      row.appendChild(name);
      row.appendChild(amt);
      item.appendChild(row);

      // Add-on selections (engraving personalisation, etc.) under the item.
      if (it.options && it.options.length > 0) {
        for (const opt of it.options) {
          const o = document.createElement('div');
          o.className = 'cf-order-item-opt';
          const k = document.createElement('span');
          k.className = 'cf-order-item-opt-k';
          k.textContent = `${opt.label}: `;
          o.appendChild(k);
          o.appendChild(document.createTextNode(opt.value));
          item.appendChild(o);
        }
      }

      items.appendChild(item);
    }
    card.appendChild(items);
  }

  const totals = document.createElement('div');
  totals.className = 'cf-order-totals';
  const addRow = (label: string, value: string, strong = false): void => {
    const row = document.createElement('div');
    row.className = strong ? 'cf-order-total-row is-total' : 'cf-order-total-row';
    const l = document.createElement('span');
    l.textContent = label;
    const v = document.createElement('span');
    v.textContent = value;
    row.appendChild(l);
    row.appendChild(v);
    totals.appendChild(row);
  };
  addRow('Items Subtotal', data.totals.itemsSubtotal);
  if (data.totals.discount) addRow('Discount', data.totals.discount);
  addRow('Shipping', data.totals.shipping);
  for (const t of data.totals.taxLines) addRow(t.label, t.amount);
  addRow('Order Total', data.totals.orderTotal, true);
  card.appendChild(totals);

  const pay = document.createElement('div');
  pay.className = data.payment.paid ? 'cf-order-pay is-paid' : 'cf-order-pay';
  pay.textContent = data.payment.paid ? `✓ Paid · ${data.payment.label}` : data.payment.label;
  card.appendChild(pay);

  return card;
}

function buildShipmentCard(
  shipment: NonNullable<OrderTrackingCard['shipment']>,
  primaryColor: string,
): HTMLElement {
  const card = document.createElement('div');
  card.className = 'cf-track-card';

  const head = document.createElement('div');
  head.className = 'cf-track-head';
  const icon = document.createElement('span');
  icon.className = 'cf-track-icon';
  icon.innerHTML = ICON_TRUCK; // trusted constant, no user data
  const carrier = document.createElement('span');
  carrier.className = 'cf-track-carrier';
  carrier.textContent = shipment.carrier;
  head.appendChild(icon);
  head.appendChild(carrier);
  card.appendChild(head);

  const metaParts: string[] = [];
  if (shipment.trackingNumber) metaParts.push(`AWB ${shipment.trackingNumber}`);
  if (shipment.estimatedDelivery) metaParts.push(`ETA ${shipment.estimatedDelivery}`);
  if (metaParts.length > 0) {
    const meta = document.createElement('div');
    meta.className = 'cf-track-meta';
    meta.textContent = metaParts.join('  ·  ');
    card.appendChild(meta);
  }

  if (shipment.events.length > 0) {
    const timeline = document.createElement('div');
    timeline.className = 'cf-track-timeline';
    shipment.events.forEach((e, i) => {
      const event = document.createElement('div');
      event.className = i === 0 ? 'cf-track-event is-current' : 'cf-track-event';

      const dot = document.createElement('span');
      dot.className = 'cf-track-dot';
      if (i === 0) dot.style.background = primaryColor;

      const body = document.createElement('div');
      body.className = 'cf-track-event-body';
      const msg = document.createElement('div');
      msg.className = 'cf-track-event-msg';
      msg.textContent = e.message;
      body.appendChild(msg);

      const sub = [e.location, e.timestamp].filter(Boolean).join('  ·  ');
      if (sub) {
        const subEl = document.createElement('div');
        subEl.className = 'cf-track-event-sub';
        subEl.textContent = sub;
        body.appendChild(subEl);
      }

      event.appendChild(dot);
      event.appendChild(body);
      timeline.appendChild(event);
    });
    card.appendChild(timeline);
  } else {
    // No scan history yet — show the current status as a single line.
    const status = document.createElement('div');
    status.className = 'cf-track-status';
    status.textContent = shipment.status;
    card.appendChild(status);
  }

  return card;
}
