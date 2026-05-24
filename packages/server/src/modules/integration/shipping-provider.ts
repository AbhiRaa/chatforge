import type { ShipmentTracking } from '@chatforge/core';

/**
 * A logistics/courier-aggregator integration. Implementations resolve a
 * merchant's order to a live shipment status without the caller knowing which
 * provider (NimbusPost, Shiprocket, …) is configured for the tenant.
 *
 * The bridge is the merchant's own order number — the aggregator stores it as
 * the shipment's `order_number`/`channel_order_id`, so we never need an AWB
 * written back onto the WooCommerce order (surgicalshoppe's dispatched orders
 * carry no AWB in WC meta).
 *
 * Returns null when there's no shipment for the order yet (e.g. not dispatched)
 * or the lookup fails — order tracking degrades to the order summary alone
 * rather than erroring.
 */
export interface ShippingProvider {
  trackByOrderId(orderNumber: string): Promise<ShipmentTracking | null>;
}
