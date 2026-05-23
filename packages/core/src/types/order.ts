import { z } from 'zod';

export const OrderLineItemSchema = z.object({
  id: z.string(),
  productId: z.string(),
  name: z.string(),
  quantity: z.number(),
  price: z.number(),
  total: z.number(),
  sku: z.string().default(''),
  image: z.string().url().optional(),
  /**
   * Visible per-item add-on selections (WooCommerce line-item `meta_data` with
   * a display label), e.g. engraving personalisation: "Free Personalized
   * Engraving" → "ANIRUDDHA KABRA". Hidden/internal meta (underscore-prefixed
   * or `[hidden]`) is excluded upstream. Empty for plain items.
   */
  options: z
    .array(z.object({ label: z.string(), value: z.string() }))
    .default([]),
});
export type OrderLineItem = z.infer<typeof OrderLineItemSchema>;

export const OrderAddressSchema = z.object({
  firstName: z.string().default(''),
  lastName: z.string().default(''),
  company: z.string().default(''),
  address1: z.string().default(''),
  address2: z.string().default(''),
  city: z.string().default(''),
  state: z.string().default(''),
  postcode: z.string().default(''),
  country: z.string().default(''),
  phone: z.string().default(''),
});
export type OrderAddress = z.infer<typeof OrderAddressSchema>;

/** One scan/checkpoint in a shipment's journey (a courier tracking event). */
export const TrackingEventSchema = z.object({
  /** Human-readable event, e.g. "Out For Pickup", "In Transit". */
  message: z.string(),
  location: z.string().optional(),
  /** ISO timestamp of the scan, when the courier provides it. */
  timestamp: z.string().optional(),
});
export type TrackingEvent = z.infer<typeof TrackingEventSchema>;

export const ShipmentTrackingSchema = z.object({
  trackingNumber: z.string(),
  carrier: z.string(),
  status: z.string(),
  estimatedDelivery: z.string().optional(),
  trackingUrl: z.string().url().optional(),
  currentLocation: z.string().optional(),
  lastUpdate: z.string().optional(),
  /**
   * Full scan history, most-recent first, for the package-journey timeline.
   * Empty when the courier exposes only a current status. The latest event is
   * also surfaced via currentLocation/lastUpdate for non-timeline consumers.
   */
  events: z.array(TrackingEventSchema).default([]),
});
export type ShipmentTracking = z.infer<typeof ShipmentTrackingSchema>;

export const OrderSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  orderNumber: z.string(),
  // Free-form string, NOT an enum. WooCommerce supports arbitrary custom
  // order statuses per merchant (e.g. surgicalshoppe's `send-for-engravi`,
  // `dispatched`, `cancel-request`). The prior z.enum forced a lossy
  // `mapOrderStatus()` clobber in the WC adapter that downgraded every
  // unknown status to 'pending' — telling paid customers their payment was
  // pending. Status display is handled by the per-tenant status-label map;
  // see order-tracking.service formatStatus().
  status: z.string(),
  total: z.number(),
  subtotal: z.number(),
  tax: z.number().default(0),
  shipping: z.number().default(0),
  discount: z.number().default(0),
  currency: z.string().default('INR'),
  paymentMethod: z.string().default(''),
  customerEmail: z.string().default(''),
  customerName: z.string().default(''),
  billingAddress: OrderAddressSchema.optional(),
  shippingAddress: OrderAddressSchema.optional(),
  lineItems: z.array(OrderLineItemSchema).default([]),
  tracking: ShipmentTrackingSchema.optional(),
  /**
   * Tax breakdown as WooCommerce reports it (`tax_lines`), so the chat can
   * mirror the merchant's order summary — e.g. "GST (5%)" rather than a bare
   * "Tax". Empty when the store charges no tax. `ratePercent` is null when WC
   * doesn't supply a rate.
   */
  taxLines: z
    .array(
      z.object({
        label: z.string(),
        ratePercent: z.number().nullable().default(null),
        amount: z.number(),
      }),
    )
    .default([]),
  dateCreated: z.string(),
  dateModified: z.string().optional(),
  /**
   * When payment was captured, per the WooCommerce `date_paid` field. Null
   * for unpaid orders. Critical for the UPI/manual-gateway case: those
   * orders keep `status: 'pending'` until an admin manually advances them,
   * so `datePaid` being set is the truth signal that the customer HAS paid
   * even while the status still reads pending.
   */
  datePaid: z.string().nullable().default(null),
  metadata: z.record(z.unknown()).default({}),
});
export type Order = z.infer<typeof OrderSchema>;
