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

export const ShipmentTrackingSchema = z.object({
  trackingNumber: z.string(),
  carrier: z.string(),
  status: z.string(),
  estimatedDelivery: z.string().optional(),
  trackingUrl: z.string().url().optional(),
  currentLocation: z.string().optional(),
  lastUpdate: z.string().optional(),
});
export type ShipmentTracking = z.infer<typeof ShipmentTrackingSchema>;

export const OrderSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  orderNumber: z.string(),
  status: z.enum([
    'pending',
    'processing',
    'on-hold',
    'completed',
    'cancelled',
    'refunded',
    'failed',
    'trash',
  ]),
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
  dateCreated: z.string(),
  dateModified: z.string().optional(),
  metadata: z.record(z.unknown()).default({}),
});
export type Order = z.infer<typeof OrderSchema>;
