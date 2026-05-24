import pino from 'pino';

import type { Order, ShipmentTracking } from '@chatforge/core';

import { toE164 } from '../../lib/phone.js';

const logger = pino({ name: 'order-tracking' });

import { WooCommerceAdapter, type WooCommerceConfig } from './woocommerce.adapter.js';
import { ShiprocketAdapter, type ShiprocketConfig } from './shiprocket.adapter.js';
import { NimbusPostAdapter, type NimbusPostConfig } from './nimbuspost.adapter.js';
import type { ShippingProvider } from './shipping-provider.js';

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

/**
 * Copy returned when the visitor signals they want to track an order but
 * hasn't given the order number yet (e.g. they tapped the "Track Order"
 * quick-action). Setting the `awaitingOrderId` conversation state lets the
 * NEXT bare-number message be accepted as the order ID — see
 * `detectTrackIntentWithoutId` / `extractBareOrderId`.
 */
export const ORDER_TRACKING_ASK_ORDER_ID_MESSAGE =
  "Sure — what's your order number? You'll find it in your order confirmation email or SMS (it's usually a 5–6 digit number).";

export interface OrderTrackingConfig {
  woocommerce: WooCommerceConfig;
  /** NimbusPost logistics (tenant #1). Takes precedence over `shiprocket` when both are set. */
  nimbuspost?: NimbusPostConfig;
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
  /** Structured payload for the widget's rich order card + journey timeline. */
  card: OrderTrackingCardPayload;
}

/**
 * Display-ready order-tracking payload for the widget card. All money/dates
 * are pre-formatted server-side (same helpers as the markdown response) so the
 * widget just lays it out and the two presentations never drift.
 */
export interface OrderTrackingCardPayload {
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
    // Resolve the tenant's configured logistics provider. NimbusPost wins when
    // both are set. Tracking is best-effort: a courier-API failure must NOT
    // sink the whole order-tracking reply — we still return the order summary.
    const provider: ShippingProvider | null = config.nimbuspost
      ? new NimbusPostAdapter(config.nimbuspost)
      : config.shiprocket
        ? new ShiprocketAdapter(config.shiprocket)
        : null;

    let tracking: ShipmentTracking | null = null;
    if (provider) {
      try {
        tracking = await provider.trackByOrderId(order.orderNumber);
      } catch (err) {
        logger.warn(
          { orderNumber: order.orderNumber, err: err instanceof Error ? err.message : String(err) },
          'order_tracking.shipment_lookup_failed',
        );
      }
    }
    return {
      order,
      tracking,
      formattedResponse: formatOrderResponse(order, tracking, config.statusLabels),
      card: buildOrderTrackingCard(order, tracking, config.statusLabels),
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

    let orderId: string | null = null;
    if (hasIntent) {
      for (const pattern of ORDER_ID_PATTERNS) {
        const match = message.match(pattern);
        if (match?.[1]) {
          orderId = match[1];
          break;
        }
      }
    }

    // No keyword-anchored order ID, but an order number pasted TOGETHER with a
    // verifying credential ("119716 me@x.com" / "119716 9876543210") is an
    // unambiguous, identity-bound tracking attempt — exactly the format we ask
    // for, which customers paste without ever typing "order"/"track". Safe to
    // honour: the credential gates the lookup, so it can't enumerate the order
    // table (the original reason bare-digit lookups were removed).
    if (!orderId) {
      orderId = this.extractOrderIdWithCredential(message, countryCode) ?? null;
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
   * Extract an order ID from a no-keyword message ONLY when it also carries a
   * verifying credential (email or phone). Strips the email + phone blobs first
   * so their digits aren't mistaken for the order number, then takes a 5–9
   * digit run — wide enough for real order numbers, narrow enough to skip
   * short model SKUs (e.g. "5960") and 10+ digit phones/barcodes, which keeps
   * "I want the 5960, email me" from mis-firing as a track request.
   */
  private extractOrderIdWithCredential(
    message: string,
    countryCode?: string,
  ): string | undefined {
    // Find the order-number-shaped token first (5–9 digits), with emails
    // removed so their digits don't count. `\b\d{5,9}\b` won't match a 10-digit
    // phone (no internal word boundary), so "119716 9403195044" yields 119716.
    const withoutEmail = message.replace(
      /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
      ' ',
    );
    const match = withoutEmail.match(/\b(\d{5,9})\b/);
    if (!match) return undefined;
    const candidate = match[1];

    // Require a verifying credential to ALSO be present — email, or a phone
    // found with the candidate order number excluded (so the phone blob is
    // isolated from the order number). No credential → not a tracking attempt.
    const hasEmail = !!this.extractEmail(message);
    const hasPhone = !!this.extractPhone(message, candidate, countryCode);
    if (!hasEmail && !hasPhone) return undefined;

    return candidate;
  }

  /**
   * High-precision detector for "I want to track an existing order" WITHOUT an
   * order number — the gap that left the "Track Order" quick-action flow dead
   * (tap chip → bot/LLM chats → never actually looks up).
   *
   * Deliberately NARROWER than detectOrderIntent's keyword set: it requires a
   * track verb (track/trace/"where is") paired with an order noun, so general
   * questions that merely mention shipping/delivery ("what's your delivery
   * time?", "do you ship to Delhi?", "I want to place an order") do NOT trip
   * it. A match makes the intercept ask for the order number and enter the
   * `awaitingOrderId` state; it never performs a lookup by itself.
   */
  detectTrackIntentWithoutId(message: string): boolean {
    const lower = message.toLowerCase().trim();
    if (!lower) return false;
    // The "Track Order" quick-action label and bare track phrasings.
    if (/^track(\s+(my\s+)?(order|package|parcel|shipment))?$/.test(lower)) return true;
    if (/^(order status|my order|where(?:'?s| is) my order)$/.test(lower)) return true;
    // "where is/'s/are my order/package/…"
    if (
      /\bwhere(?:'?s| is| are)\b/.test(lower) &&
      /\b(order|package|parcel|shipment|consignment|delivery)\b/.test(lower)
    ) {
      return true;
    }
    // "track/trace … order/package/…"
    if (
      /\b(track|tracking|trace)\b/.test(lower) &&
      /\b(order|package|parcel|shipment|consignment)\b/.test(lower)
    ) {
      return true;
    }
    // "order status", "status of my order"
    if (/\b(order|package|parcel|shipment)\s+status\b/.test(lower)) return true;
    if (/\bstatus of (?:my |the |this )?(?:order|package|parcel|shipment)\b/.test(lower)) {
      return true;
    }
    return false;
  }

  /**
   * Extract a bare order number from a reply we explicitly solicited ("what's
   * your order number?"). Accepts ONLY when the number is the dominant content
   * (≤8 non-digit alphanumerics left over), so we don't grab a SKU out of a
   * product question like "do you have 5960?". Used exclusively in the
   * `awaitingOrderId` state — never on cold messages — so the cold-path
   * enumeration guard (no bare-digit lookups) is fully preserved.
   */
  extractBareOrderId(message: string): string | undefined {
    const match = message.match(/\d{3,}/);
    if (!match) return undefined;
    const leftover = message.replace(/\d{3,}/, '').replace(/[^a-z0-9]/gi, '');
    if (leftover.length > 8) return undefined;
    return match[0];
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

  // ── Header: order number, human-readable status, order date ─────────
  lines.push(`**Order #${order.orderNumber}**`);
  lines.push(`Status: ${formatStatus(order, statusLabels)}`);
  lines.push(`Ordered: ${formatOrderDate(order.dateCreated)}`);

  // Status-aware next step so the customer knows what's actually happening.
  const guidance = statusGuidance(order, tracking !== null);
  if (guidance) {
    lines.push('');
    lines.push(guidance);
  }

  // ── Items ───────────────────────────────────────────────────────────
  if (order.lineItems.length > 0) {
    lines.push('');
    lines.push('**Items**');
    for (const item of order.lineItems) {
      // Drop the "× 1" noise; only annotate quantity when it's > 1.
      const qty = item.quantity > 1 ? ` (×${item.quantity})` : '';
      lines.push(`- ${item.name}${qty} — ${formatINR(item.total)}`);
      // Add-on selections (e.g. engraving personalisation) as sub-bullets.
      for (const opt of item.options) {
        lines.push(`  - ${opt.label}: ${opt.value}`);
      }
    }
  }

  // ── Totals: mirror the WooCommerce order summary the merchant sees
  //    (Items Subtotal / Shipping / GST / Order Total / Paid). ──────────
  lines.push('');
  const subtotal = order.subtotal > 0 ? order.subtotal : itemsSubtotal(order);
  lines.push(`Items Subtotal: ${formatINR(subtotal)}`);
  if (order.discount > 0) lines.push(`Discount: −${formatINR(order.discount)}`);
  lines.push(`Shipping: ${order.shipping > 0 ? formatINR(order.shipping) : 'Free'}`);
  for (const taxLine of taxSummaryLines(order)) lines.push(taxLine);
  lines.push(`**Order Total: ${formatINR(order.total)}**`);

  // ── Payment: derive paid/awaiting from date_paid (the truth signal for
  //    UPI/manual gateways), not the verbose gateway marketing title. ──
  const payment = paymentSummary(order);
  if (payment) lines.push(payment);

  // ── Shipment / tracking ─────────────────────────────────────────────
  if (tracking) {
    lines.push('');
    lines.push('**Shipping Update**');
    lines.push(`Carrier: ${tracking.carrier}`);
    if (tracking.trackingNumber) {
      lines.push(`Tracking #: ${tracking.trackingNumber}`);
    }
    lines.push(`Status: ${tracking.status}`);

    if (tracking.currentLocation) {
      lines.push(`Location: ${tracking.currentLocation}`);
    }
    if (tracking.estimatedDelivery) {
      lines.push(`Estimated delivery: ${tracking.estimatedDelivery}`);
    }
    if (tracking.trackingUrl) {
      lines.push(`[Track your shipment →](${tracking.trackingUrl})`);
    }
  }

  return lines.join('\n');
}

const INR_FORMAT = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Indian-grouped rupee amount, invoice-style with 2 decimals (₹8,636.25). */
function formatINR(amount: number): string {
  return `₹${INR_FORMAT.format(amount)}`;
}

/** "5" / "18.5" — render a tax rate without forcing trailing-zero decimals. */
function formatRate(rate: number): string {
  return String(rate);
}

/**
 * Tax summary lines mirroring WooCommerce. Prefers the structured `tax_lines`
 * (so we render "GST (5%)" with the merchant's own label + rate); falls back
 * to a single generic "Tax" line from the order total tax when WC didn't break
 * it out. Empty for tax-free orders.
 */
/** Tax-line label with the rate, de-duping when the WC label already shows it. */
function taxLineLabel(t: Order['taxLines'][number]): string {
  const label = t.label || 'Tax';
  // Many stores already bake the rate into the WC tax-rate label ("GST (5%)").
  // Only append the rate ourselves when the label doesn't already show a
  // percentage — otherwise we'd render "GST (5%) (5%)".
  const rate =
    t.ratePercent != null && !label.includes('%') ? ` (${formatRate(t.ratePercent)}%)` : '';
  return `${label}${rate}`;
}

/** Structured tax entries (label + formatted amount) shared by the card + markdown. */
function taxEntries(order: Order): Array<{ label: string; amount: string }> {
  if (order.taxLines.length > 0) {
    return order.taxLines.map((t) => ({ label: taxLineLabel(t), amount: formatINR(t.amount) }));
  }
  return order.tax > 0 ? [{ label: 'Tax', amount: formatINR(order.tax) }] : [];
}

function taxSummaryLines(order: Order): string[] {
  return taxEntries(order).map((e) => `${e.label}: ${e.amount}`);
}

/** "21 May 2026" — unambiguous, vs the bare "21/5/2026". Falls back to the raw value if unparseable. */
function formatOrderDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function itemsSubtotal(order: Order): number {
  return order.lineItems.reduce((sum, item) => sum + item.total, 0);
}

/**
 * Condense a verbose WooCommerce `payment_method_title` (e.g. "Pay with UPI
 * QR Code With No Additional Charges") to a short customer-friendly label.
 * Falls back to the raw title only if it's already short, else omits it —
 * gateway marketing copy isn't useful to a customer checking their order.
 */
function cleanPaymentMethod(title: string): string {
  const t = title.toLowerCase().trim();
  if (!t) return '';
  if (t.includes('upi')) return 'UPI';
  if (t.includes('cash on delivery') || /\bcod\b/.test(t)) return 'Cash on Delivery';
  if (t.includes('net banking') || t.includes('netbanking')) return 'Net Banking';
  if (t.includes('credit') || t.includes('debit') || t.includes('card')) return 'Card';
  if (t.includes('razorpay')) return 'Razorpay';
  if (t.includes('paypal')) return 'PayPal';
  return title.length <= 24 ? title : '';
}

/**
 * Payment summary built from `date_paid` (the reliable signal), not `status`:
 * UPI/manual-capture orders stay `pending` after payment until an admin
 * advances them, so `date_paid` being set is what tells us the money arrived.
 * When paid, mirrors WC's "Paid: ₹amount" with method + date appended.
 */
/** Paid/awaiting + a display value, shared by the card and the markdown line. */
function paymentInfo(order: Order): { paid: boolean; value: string } {
  const method = cleanPaymentMethod(order.paymentMethod);
  if (order.datePaid) {
    const parts = [formatINR(order.total)];
    if (method) parts.push(method);
    parts.push(formatOrderDate(order.datePaid));
    return { paid: true, value: parts.join(' · ') };
  }
  if (order.status === 'pending') {
    return { paid: false, value: method ? `Awaiting payment (${method})` : 'Awaiting payment' };
  }
  return { paid: false, value: method };
}

function paymentSummary(order: Order): string {
  const { paid, value } = paymentInfo(order);
  if (!value) return '';
  return paid ? `Paid: ${value}` : `Payment: ${value}`;
}

/** "24 May, 8:05 am" in IST (tenant #1). TODO: per-tenant timezone (multi-tenant hardening). */
function formatEventTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const date = d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });
  const time = d.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
  return `${date}, ${time}`;
}

/** Build the structured card payload from the same order/tracking + formatters as the markdown. */
function buildOrderTrackingCard(
  order: Order,
  tracking: ShipmentTracking | null,
  statusLabels?: Record<string, string>,
): OrderTrackingCardPayload {
  const payment = paymentInfo(order);
  const subtotal = order.subtotal > 0 ? order.subtotal : itemsSubtotal(order);

  return {
    orderNumber: order.orderNumber,
    statusLabel: formatStatus(order, statusLabels),
    orderedDate: formatOrderDate(order.dateCreated),
    items: order.lineItems.map((i) => ({
      name: i.name,
      quantity: i.quantity,
      total: formatINR(i.total),
      ...(i.options.length > 0 ? { options: i.options } : {}),
    })),
    totals: {
      itemsSubtotal: formatINR(subtotal),
      shipping: order.shipping > 0 ? formatINR(order.shipping) : 'Free',
      ...(order.discount > 0 ? { discount: `−${formatINR(order.discount)}` } : {}),
      taxLines: taxEntries(order),
      orderTotal: formatINR(order.total),
    },
    payment: { paid: payment.paid, label: payment.value },
    ...(tracking
      ? {
          shipment: {
            carrier: tracking.carrier,
            ...(tracking.trackingNumber ? { trackingNumber: tracking.trackingNumber } : {}),
            status: tracking.status,
            ...(tracking.estimatedDelivery
              ? { estimatedDelivery: tracking.estimatedDelivery }
              : {}),
            events: tracking.events.map((e) => ({
              message: e.message,
              ...(e.location ? { location: e.location } : {}),
              ...(e.timestamp ? { timestamp: formatEventTime(e.timestamp) } : {}),
            })),
          },
        }
      : {}),
  };
}

/**
 * One short, honest next-step line per status. Returns '' when there's nothing
 * useful to add (e.g. an unknown custom status we won't invent claims about).
 * `hasTracking` suppresses the "you'll get tracking once it ships" line when a
 * live shipment is already attached.
 */
function statusGuidance(order: Order, hasTracking: boolean): string {
  const s = order.status;
  if (s === 'pending') {
    return order.datePaid
      ? "We've received your payment and are confirming your order."
      : "We're waiting for your payment to be completed.";
  }
  if (s === 'processing') {
    return hasTracking
      ? ''
      : "We're preparing your order for shipping — tracking details will appear here once it ships.";
  }
  if (s === 'on-hold') return 'This order is on hold. Our team may reach out to confirm a few details.';
  if (s === 'completed') return 'This order is complete. Thank you for shopping with us!';
  if (s === 'cancelled') return 'This order was cancelled. Let me know if you have any questions.';
  if (s === 'refunded') return 'This order has been refunded.';
  if (s === 'failed') return "This order's payment didn't go through.";
  if (/engrav/.test(s)) return 'Your order is being personalised before dispatch.';
  // Shipping-stage custom statuses — suppressed when a live shipment block is
  // already shown below (it says it better, with courier + location).
  if (!hasTracking && /dispatch|ship/.test(s)) return 'Your order has been dispatched and is on its way.';
  if (!hasTracking && /pick/.test(s)) return 'Your order is booked for pickup.';
  return '';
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
