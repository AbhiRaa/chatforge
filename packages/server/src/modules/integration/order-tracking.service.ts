import type { Order, ShipmentTracking } from '@chatforge/core';

import { toE164 } from '../../lib/phone.js';

import { WooCommerceAdapter, type WooCommerceConfig } from './woocommerce.adapter.js';
import { ShiprocketAdapter, type ShiprocketConfig } from './shiprocket.adapter.js';

export interface OrderTrackingConfig {
  woocommerce: WooCommerceConfig;
  shiprocket?: ShiprocketConfig;
}

export interface OrderTrackingResult {
  order: Order;
  tracking: ShipmentTracking | null;
  formattedResponse: string;
}

const ORDER_ID_PATTERNS = [
  /(?:order|tracking)\s*(?:#|number|no\.?|id)?\s*[:\-]?\s*(\d{3,})/i,
  /#(\d{3,})/,
  /\b(\d{4,})\b/,
];

export class OrderTrackingService {
  async trackOrder(
    orderId: string,
    config: OrderTrackingConfig,
  ): Promise<OrderTrackingResult | null> {
    const wc = new WooCommerceAdapter(config.woocommerce);
    const order = await wc.getOrder(orderId);

    if (!order) return null;

    return this.attachTrackingAndFormat(order, config);
  }

  /**
   * Identity-verified order lookup by ID + billing email. Mismatched email,
   * missing order, and missing stored email all collapse to a null return so
   * the caller cannot distinguish between cases (existence-leak guard). The
   * caller is responsible for surfacing a generic "couldn't verify" message.
   */
  async trackOrderByEmail(
    orderId: string,
    email: string,
    config: OrderTrackingConfig,
  ): Promise<OrderTrackingResult | null> {
    const wc = new WooCommerceAdapter(config.woocommerce);
    const order = await wc.getOrderByIdAndEmail(orderId, email);
    if (!order) return null;
    return this.attachTrackingAndFormat(order, config);
  }

  /**
   * Identity-verified order lookup by ID + billing phone. The supplied phone
   * and the order's billing.phone are both normalized to E.164 (using the
   * tenant's configured country code, default `+91`) before exact comparison,
   * so a customer who supplies `9811009907` matches a stored `+91 98110 09907`
   * cleanly. Returns null on any mismatch — same existence-leak guard as
   * `trackOrderByEmail`.
   */
  async trackOrderByPhone(
    orderId: string,
    phone: string,
    config: OrderTrackingConfig,
    countryCode?: string,
  ): Promise<OrderTrackingResult | null> {
    const wc = new WooCommerceAdapter(config.woocommerce);
    const order = await wc.getOrder(orderId);
    if (!order) return null;

    const stored = toE164(order.billingAddress?.phone ?? '', countryCode);
    const supplied = toE164(phone, countryCode);
    if (!stored || !supplied || stored !== supplied) return null;

    return this.attachTrackingAndFormat(order, config);
  }

  private async attachTrackingAndFormat(
    order: Order,
    config: OrderTrackingConfig,
  ): Promise<OrderTrackingResult> {
    let tracking: ShipmentTracking | null = null;
    if (config.shiprocket) {
      const shiprocket = new ShiprocketAdapter(config.shiprocket);
      tracking = await shiprocket.trackByOrderId(order.orderNumber);
    }
    return {
      order,
      tracking,
      formattedResponse: formatOrderResponse(order, tracking),
    };
  }

  detectOrderIntent(message: string): string | null {
    const lower = message.toLowerCase();

    const intentKeywords = [
      'order',
      'track',
      'tracking',
      'shipment',
      'delivery',
      'where is my',
      'order status',
      'shipping status',
    ];

    const hasIntent = intentKeywords.some((keyword) => lower.includes(keyword));
    if (!hasIntent) return null;

    for (const pattern of ORDER_ID_PATTERNS) {
      const match = message.match(pattern);
      if (match?.[1]) return match[1];
    }

    return null;
  }
}

function formatOrderResponse(order: Order, tracking: ShipmentTracking | null): string {
  const lines: string[] = [];

  lines.push(`**Order #${order.orderNumber}**`);
  lines.push(`Status: ${formatStatus(order.status)}`);
  lines.push(`Date: ${new Date(order.dateCreated).toLocaleDateString('en-IN')}`);
  lines.push('');

  if (order.lineItems.length > 0) {
    lines.push('**Items:**');
    for (const item of order.lineItems) {
      lines.push(`- ${item.name} × ${item.quantity} — ₹${item.total}`);
    }
    lines.push('');
  }

  lines.push(`**Total:** ₹${order.total}`);

  if (order.paymentMethod) {
    lines.push(`Payment: ${order.paymentMethod}`);
  }

  if (tracking) {
    lines.push('');
    lines.push('**Shipping Update:**');
    lines.push(`Carrier: ${tracking.carrier}`);
    lines.push(`Status: ${tracking.status}`);

    if (tracking.currentLocation) {
      lines.push(`Location: ${tracking.currentLocation}`);
    }
    if (tracking.estimatedDelivery) {
      lines.push(`Estimated Delivery: ${tracking.estimatedDelivery}`);
    }
    if (tracking.trackingUrl) {
      lines.push(`Track here: ${tracking.trackingUrl}`);
    }
  } else if (order.status === 'processing') {
    lines.push('');
    lines.push('Your order is being prepared for shipping. Tracking details will be available once shipped.');
  }

  return lines.join('\n');
}

function formatStatus(status: string): string {
  const map: Record<string, string> = {
    pending: 'Payment Pending',
    processing: 'Processing',
    'on-hold': 'On Hold',
    completed: 'Delivered',
    cancelled: 'Cancelled',
    refunded: 'Refunded',
    failed: 'Failed',
  };
  return map[status] ?? status;
}
