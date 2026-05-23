import type { Order, ShipmentTracking } from '@chatforge/core';

import { toE164 } from '../../lib/phone.js';

import { WooCommerceAdapter, type WooCommerceConfig } from './woocommerce.adapter.js';
import { ShiprocketAdapter, type ShiprocketConfig } from './shiprocket.adapter.js';

/**
 * Generic copy returned for any failure mode that could leak order existence:
 * mismatched email, mismatched phone, or order-not-found. The caller MUST NOT
 * substitute a more-specific message for any of these branches — distinguishing
 * "wrong email" from "no such order" is the leak we're plugging.
 *
 * Free of lead-capture phrasing per Phase 2 Adjustment A: no "share your
 * contact details", no "we'll follow up". The handoff offer is an actionable
 * signal the widget renders as a button, not an automatic ticket.
 */
export const ORDER_TRACKING_FAILCLOSED_MESSAGE =
  "I couldn't verify those details against an order in our system. If you'd like, I can connect you with our support team for further help.";

/**
 * Copy returned when the visitor supplied an order ID but no verifying
 * credential (email or phone) in the current message OR the previous two
 * visitor messages. The conversation state stores `pendingOrderTracking`
 * so a follow-up message containing only the credential can complete
 * verification without re-asking for the order ID.
 */
export const ORDER_TRACKING_NEEDS_CREDENTIAL_MESSAGE =
  "Sure — to confirm it's your order, please share the email address or phone number you used at checkout.";

export interface OrderTrackingConfig {
  woocommerce: WooCommerceConfig;
  shiprocket?: ShiprocketConfig;
  /**
   * Per-tenant order-status display labels, keyed by raw WC status slug
   * (`send-for-engravi` → "Sent for Engraving"). Auto-discovered from the
   * merchant's WooCommerce; see wc-status-labels.service.ts. When absent or
   * missing a key, formatStatus() falls back to built-in defaults then a
   * title-cased slug. WooCommerce-only by construction — the chat controller
   * only populates OrderTrackingConfig when WC credentials are present.
   */
  statusLabels?: Record<string, string>;
  /**
   * ISO timestamp of the last successful label discovery. Read by the chat
   * intercept's staleness gate (>24h → fire a background refresh). Not used
   * by formatStatus().
   */
  statusLabelsUpdatedAt?: string;
}

export interface OrderTrackingResult {
  order: Order;
  tracking: ShipmentTracking | null;
  formattedResponse: string;
}

// Order-ID extraction.
//
// Pattern #1 — keyword-anchored: `order|tracking` followed by an optional
// `#|number|no.|id` token, then an optional natural-language separator
// (`is`, `:`, `-`, `=`), then the digits. Allowing `is` is the fix for
// "my order id is 12345" — without it the prior implementation fell
// through to a bare-digits fallback.
//
// Pattern #2 — `#NNN` form, no keyword required.
//
// The prior bare-digits fallback (`\b\d{4,}\b`) was removed: combined with
// keyword-on-substring matching ("ordered" matches `order`) and zero-authz
// lookup it let arbitrary 4-digit tokens enumerate the order table. The
// caller (chat.service intercept) now collects email/phone from the same
// message and rejects untyped lookups.
const ORDER_ID_PATTERNS = [
  /(?:order|tracking)\s*(?:#|number|no\.?|id)?\s*(?:is|:|-|=)?\s*(\d{3,})/i,
  /#(\d{3,})/,
];

const EMAIL_REGEX = /(?<![@\w])[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
// Loose digit-blob extractor; the actual format check is delegated to
// toE164 against the tenant's country code.
const PHONE_CANDIDATE_REGEX = /\+?\d[\d\s\-()]{6,}\d/g;

export interface OrderIntent {
  orderId: string;
  email?: string;
  phone?: string;
}

/**
 * Discriminated outcome of an identity-verified lookup.
 *
 * - `verified` — at least one supplied credential (email OR phone) matched
 *   the stored order; the formatted response is ready to render.
 * - `unverified` — the order does not exist OR none of the supplied
 *   credentials matched. Both cases collapse to the same USER-FACING copy
 *   (existence-leak guard), but the `reason` field differentiates them
 *   internally for audit + telemetry. Callers MUST NOT branch the response
 *   on `reason`.
 * - `needsCredential` — no credential was supplied. The intercept persists
 *   the orderId on the conversation so a follow-up message can complete
 *   verification.
 */
export type VerifiedTrackingOutcome =
  | { kind: 'verified'; result: OrderTrackingResult }
  | { kind: 'unverified'; reason: 'not_found' | 'mismatch' }
  | { kind: 'needsCredential'; orderId: string };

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

  /**
   * Identity-verified entry point used by the chat intercept. Tries email
   * verification first (when supplied), then phone (when supplied). Either
   * match returns `verified`. Both supplied + neither matching returns
   * `unverified`. No credential supplied returns `needsCredential` so the
   * caller can persist conversation state and prompt for one.
   */
  async trackOrderVerified(
    orderId: string,
    credentials: { email?: string; phone?: string },
    config: OrderTrackingConfig,
    countryCode?: string,
  ): Promise<VerifiedTrackingOutcome> {
    // Trim before measuring length so a whitespace-only string ('   ') is
    // treated as no credential. Without this, a stray space-padded value
    // from a malformed call site would skip the needsCredential branch and
    // hit the verification path with garbage input.
    const email =
      typeof credentials.email === 'string' ? credentials.email.trim() : '';
    const phone =
      typeof credentials.phone === 'string' ? credentials.phone.trim() : '';

    if (email.length === 0 && phone.length === 0) {
      return { kind: 'needsCredential', orderId };
    }

    if (email.length > 0) {
      const result = await this.trackOrderByEmail(orderId, email, config);
      if (result) return { kind: 'verified', result };
    }
    if (phone.length > 0) {
      const result = await this.trackOrderByPhone(orderId, phone, config, countryCode);
      if (result) return { kind: 'verified', result };
    }

    // Verification failed. Probe order existence so the unverified outcome
    // can be classified as 'not_found' vs 'mismatch' for AUDIT only — the
    // user-facing copy still collapses both into the same fail-closed
    // message. One extra GET on a fail path; the WC rate budget tolerates
    // it and most failed lookups won't be hot.
    const wc = new WooCommerceAdapter(config.woocommerce);
    const order = await wc.getOrder(orderId);
    return {
      kind: 'unverified',
      reason: order ? 'mismatch' : 'not_found',
    };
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
      formattedResponse: formatOrderResponse(order, tracking, config.statusLabels),
    };
  }

  /**
   * Extracts the order intent from a single message: order ID plus any
   * verifying credential (email or phone) supplied in the same message.
   *
   * Returns null when no order ID can be extracted; otherwise the orderId
   * is always present and email/phone are optional. The caller is responsible
   * for looking back at prior turns to fill in a credential the visitor
   * supplied earlier, and for routing to the verified / fail-closed /
   * needs-credential branches.
   *
   * `countryCode` (if provided) controls phone normalization. Defaults to
   * `+91` via `toE164`.
   */
  detectOrderIntent(message: string, countryCode?: string): OrderIntent | null {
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

    let orderId: string | null = null;
    for (const pattern of ORDER_ID_PATTERNS) {
      const match = message.match(pattern);
      if (match?.[1]) {
        orderId = match[1];
        break;
      }
    }
    if (!orderId) return null;

    const email = this.extractEmail(message);
    const phone = this.extractPhone(message, orderId, countryCode);

    return {
      orderId,
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
    };
  }

  /**
   * Pulls the first valid credential of the requested kind out of a string.
   * Used by the intercept to look back at the previous N visitor messages
   * when the current turn supplies only an order ID.
   */
  extractEmail(message: string): string | undefined {
    const match = message.match(EMAIL_REGEX);
    if (!match) return undefined;
    const candidate = match[0].trim().toLowerCase();
    if (candidate.length < 5 || candidate.length > 254) return undefined;
    return candidate;
  }

  extractPhone(
    message: string,
    excludeOrderId?: string,
    countryCode?: string,
  ): string | undefined {
    // Strip the orderId so a 6-9-digit order doesn't get re-read as a phone.
    const haystack = excludeOrderId ? message.split(excludeOrderId).join(' ') : message;
    const matches = haystack.match(PHONE_CANDIDATE_REGEX);
    if (!matches) return undefined;
    for (const candidate of matches) {
      const normalized = toE164(candidate, countryCode);
      if (normalized) return normalized;
    }
    return undefined;
  }
}

function formatOrderResponse(
  order: Order,
  tracking: ShipmentTracking | null,
  statusLabels?: Record<string, string>,
): string {
  const lines: string[] = [];

  lines.push(`**Order #${order.orderNumber}**`);
  lines.push(`Status: ${formatStatus(order, statusLabels)}`);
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

/**
 * Built-in display labels for the standard WooCommerce statuses. Used as
 * Tier 3 when the per-tenant discovered map (Tier 1/2) has no entry. Note
 * `completed` → "Completed" (not "Delivered"): WC `completed` means the
 * merchant marked the order done, which is not the same as carrier delivery,
 * and asserting delivery we can't confirm misleads the customer.
 */
const BUILTIN_STATUS_LABELS: Record<string, string> = {
  pending: 'Payment Pending',
  processing: 'Processing',
  'on-hold': 'On Hold',
  completed: 'Completed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  failed: 'Failed',
  trash: 'Cancelled',
};

/** "send-for-engravi" → "Send For Engravi"; last-resort readable fallback. */
function titleCaseSlug(slug: string): string {
  return slug
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Resolve a WC status slug to a human-readable label. Resolution order:
 *
 *   Layer A — pending-but-paid override: an order with `status: 'pending'`
 *             whose `datePaid` is set has been paid via a manual-capture
 *             gateway (UPI) the merchant advances by hand. Surface
 *             "Payment Received — Awaiting Processing" so we never tell a
 *             paid customer their payment is pending. (See the WC date_paid
 *             quirk documented on OrderSchema.datePaid.)
 *   Tier 1/2 — per-tenant discovered labels from WC /reports/orders/totals.
 *   Tier 3  — built-in defaults for standard statuses.
 *   Fallback — title-cased slug for an as-yet-undiscovered custom status.
 */
function formatStatus(order: Order, statusLabels?: Record<string, string>): string {
  const status = order.status;

  if (status === 'pending' && order.datePaid) {
    return 'Payment Received — Awaiting Processing';
  }

  return statusLabels?.[status] ?? BUILTIN_STATUS_LABELS[status] ?? titleCaseSlug(status);
}
