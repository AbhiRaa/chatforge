import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { OrderTrackingService } from '../order-tracking.service.js';
import { wcOrder, shiprocketTrackingResponse } from './fixtures/woocommerce.js';

function mockFetchResponse(data: unknown) {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    json: () => Promise.resolve(data),
    text: () => Promise.resolve(JSON.stringify(data)),
    headers: new Headers(),
  } as unknown as Response;
}

function mockFetchError(status: number) {
  return {
    ok: false,
    status,
    statusText: 'Error',
    json: () => Promise.resolve({}),
    text: () => Promise.resolve(''),
    headers: new Headers(),
  } as unknown as Response;
}

const TEST_CONFIG = {
  woocommerce: {
    url: 'https://test-store.example.com',
    consumerKey: 'ck_test',
    consumerSecret: 'cs_test',
    rateLimit: 1000,
  },
  shiprocket: {
    email: 'test@test.com',
    password: 'testpass',
    baseUrl: 'https://api.shiprocket.test/v1/external',
  },
};

describe('OrderTrackingService', () => {
  let service: OrderTrackingService;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let fetchSpy: any;

  beforeEach(() => {
    service = new OrderTrackingService();
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('detectOrderIntent', () => {
    it('detects "Where is my order #12345"', () => {
      expect(service.detectOrderIntent('Where is my order #12345')).toEqual({ orderId: '12345' });
    });

    it('detects "Track order 12345"', () => {
      expect(service.detectOrderIntent('Track order 12345')).toEqual({ orderId: '12345' });
    });

    it('detects "my order id is 5001" (Pattern #1 with "is" separator)', () => {
      expect(service.detectOrderIntent('my order id is 5001')).toEqual({ orderId: '5001' });
    });

    it('detects "tracking number 98765"', () => {
      expect(service.detectOrderIntent('Can you check tracking number 98765')).toEqual({
        orderId: '98765',
      });
    });

    it('detects "where is my delivery #5001"', () => {
      expect(service.detectOrderIntent('where is my delivery #5001')).toEqual({ orderId: '5001' });
    });

    it('returns null for non-order messages', () => {
      expect(service.detectOrderIntent('What surgical scissors do you have?')).toBeNull();
    });

    it('returns null for messages with order keyword but no number', () => {
      expect(service.detectOrderIntent('How do I place an order?')).toBeNull();
    });

    it('returns null for messages with short numbers (< 3 digits)', () => {
      expect(service.detectOrderIntent('I ordered 2 items')).toBeNull();
    });

    it('returns null for bare-digit messages without keyword anchor', () => {
      // Pattern #3 (`/\b\d{4,}\b/`) was dropped — bare 4+ digit tokens no
      // longer trigger an order lookup. The visitor must use one of the
      // anchored phrasings ("order id 5001", "#5001", "tracking number ...").
      expect(service.detectOrderIntent('My pincode is 110001')).toBeNull();
      expect(service.detectOrderIntent('Check my shipment 7890')).toBeNull();
    });

    it('extracts email credential from same message', () => {
      expect(
        service.detectOrderIntent('My order id is 12345 and my email is foo@example.com'),
      ).toEqual({ orderId: '12345', email: 'foo@example.com' });
    });

    it('extracts phone credential from same message (E.164 normalized)', () => {
      expect(
        service.detectOrderIntent('order #12345 phone 9811009907'),
      ).toEqual({ orderId: '12345', phone: '+919811009907' });
    });

    it('detects order ID + email pasted together with NO keyword', () => {
      expect(service.detectOrderIntent('119716 sadafafroz682@gmail.com')).toEqual({
        orderId: '119716',
        email: 'sadafafroz682@gmail.com',
      });
    });

    it('detects order ID + phone pasted together with NO keyword', () => {
      expect(service.detectOrderIntent('119716 9403195044')).toEqual({
        orderId: '119716',
        phone: '+919403195044',
      });
    });

    it('does NOT fire on a short model SKU paired with a credential (no track mis-fire)', () => {
      // "I want the 5960, email me at x@y.com" — 5960 is a 4-digit SKU, not an
      // order number, so the credential-paired path must not treat it as a track.
      expect(service.detectOrderIntent('I want the 5960, email me at x@y.com')).toBeNull();
    });

    it('does NOT fire on a bare credential with no order number', () => {
      expect(service.detectOrderIntent('my email is x@y.com')).toBeNull();
      expect(service.detectOrderIntent('call me on 9403195044')).toBeNull();
    });

    it('extracts both credentials when both supplied', () => {
      expect(
        service.detectOrderIntent('order id 12345, email foo@example.com, phone 9811009907'),
      ).toEqual({
        orderId: '12345',
        email: 'foo@example.com',
        phone: '+919811009907',
      });
    });

    it('does not mistake the order ID for a phone number', () => {
      // 10-digit order ID 9876543210 starts with 9 → would E.164-normalize as
      // a valid +91 mobile if the order ID weren't excluded. Confirm the
      // exclusion logic kicks in.
      expect(service.detectOrderIntent('track order 9876543210')).toEqual({
        orderId: '9876543210',
      });
    });
  });

  describe('detectTrackIntentWithoutId', () => {
    it('fires for clear track-an-order intent with no number', () => {
      for (const m of [
        'Track Order', // the quick-action chip
        'track my order',
        'where is my order',
        "where's my package",
        'order status',
        'status of my order',
        'can you track my shipment',
      ]) {
        expect(service.detectTrackIntentWithoutId(m)).toBe(true);
      }
    });

    it('does NOT fire for general questions that merely mention shipping/order', () => {
      for (const m of [
        "what's your delivery time?",
        'do you ship to Delhi?',
        'I want to place an order',
        'how do I order this?',
        'where can I order a stethoscope', // "where" but not "where is/are"
        'return policy',
        'do you have 5960 in stock?',
      ]) {
        expect(service.detectTrackIntentWithoutId(m)).toBe(false);
      }
    });
  });

  describe('extractBareOrderId', () => {
    it('accepts a reply that is essentially just the order number', () => {
      expect(service.extractBareOrderId('119695')).toBe('119695');
      expect(service.extractBareOrderId('#119695')).toBe('119695');
      expect(service.extractBareOrderId("it's 119695")).toBe('119695');
      expect(service.extractBareOrderId('119695 thanks')).toBe('119695');
    });

    it('rejects numbers buried in a longer/product message (no SKU grabs)', () => {
      expect(service.extractBareOrderId('do you have 5960 in stock?')).toBeUndefined();
      expect(service.extractBareOrderId('what about product 2160 instead')).toBeUndefined();
      expect(service.extractBareOrderId('no number here')).toBeUndefined();
    });
  });

  describe('trackOrder', () => {
    it('returns order with tracking info when Shiprocket is configured', async () => {
      // WooCommerce order fetch
      fetchSpy.mockResolvedValueOnce(mockFetchResponse(wcOrder));
      // Shiprocket auth
      fetchSpy.mockResolvedValueOnce(mockFetchResponse({ token: 'sr_test_token' }));
      // Shiprocket order lookup
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse({
          data: [{
            id: 1,
            channel_order_id: '5001',
            shipments: [{ id: 1, awb_code: 'AWB123456789', courier_name: 'Delhivery', status: 'In Transit' }],
          }],
        }),
      );
      // Shiprocket AWB tracking
      fetchSpy.mockResolvedValueOnce(mockFetchResponse(shiprocketTrackingResponse));

      const result = await service.trackOrder('5001', TEST_CONFIG);

      expect(result).not.toBeNull();
      expect(result!.order.orderNumber).toBe('5001');
      expect(result!.order.status).toBe('processing');
      expect(result!.tracking).not.toBeNull();
      expect(result!.tracking!.carrier).toBe('Delhivery');
      expect(result!.tracking!.status).toBe('In Transit');
    });

    it('returns order without tracking when Shiprocket is not configured', async () => {
      fetchSpy.mockResolvedValueOnce(mockFetchResponse(wcOrder));

      const result = await service.trackOrder('5001', {
        woocommerce: TEST_CONFIG.woocommerce,
      });

      expect(result).not.toBeNull();
      expect(result!.order.orderNumber).toBe('5001');
      expect(result!.tracking).toBeNull();
    });

    it('returns null when order is not found', async () => {
      fetchSpy.mockResolvedValueOnce(mockFetchError(404));

      const result = await service.trackOrder('99999', TEST_CONFIG);
      expect(result).toBeNull();
    });

    it('formats response with order details', async () => {
      fetchSpy.mockResolvedValueOnce(mockFetchResponse(wcOrder));

      const result = await service.trackOrder('5001', {
        woocommerce: TEST_CONFIG.woocommerce,
      });

      expect(result!.formattedResponse).toContain('Order #5001');
      expect(result!.formattedResponse).toContain('Processing');
      expect(result!.formattedResponse).toContain('Surgical Scissors');
      expect(result!.formattedResponse).toContain('₹1,250');
    });

    it('includes shipping update in formatted response when tracking is available', async () => {
      fetchSpy.mockResolvedValueOnce(mockFetchResponse(wcOrder));
      fetchSpy.mockResolvedValueOnce(mockFetchResponse({ token: 'sr_test_token' }));
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse({
          data: [{
            id: 1,
            channel_order_id: '5001',
            shipments: [{ id: 1, awb_code: 'AWB123', courier_name: 'Delhivery', status: 'In Transit' }],
          }],
        }),
      );
      fetchSpy.mockResolvedValueOnce(mockFetchResponse(shiprocketTrackingResponse));

      const result = await service.trackOrder('5001', TEST_CONFIG);

      expect(result!.formattedResponse).toContain('Shipping Update');
      expect(result!.formattedResponse).toContain('Delhivery');
      expect(result!.formattedResponse).toContain('In Transit');
    });
  });

  describe('status display (formatStatus)', () => {
    const WC_ONLY = { woocommerce: TEST_CONFIG.woocommerce };

    it('shows the per-tenant discovered label for a custom WC status', async () => {
      // surgicalshoppe's `send-for-engravi` was the bug: the old adapter
      // clobbered it to 'pending'. Now it passes through verbatim and the
      // discovered statusLabels map renders the merchant's real name.
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse({ ...wcOrder, status: 'send-for-engravi' }),
      );

      const result = await service.trackOrder('5001', {
        ...WC_ONLY,
        statusLabels: { 'send-for-engravi': 'Sent for Engraving' },
      });

      expect(result!.formattedResponse).toContain('Status: Sent for Engraving');
      expect(result!.formattedResponse).not.toContain('Payment Pending');
    });

    it('title-cases an undiscovered custom status as a readable fallback', async () => {
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse({ ...wcOrder, status: 'send-for-engravi' }),
      );

      const result = await service.trackOrder('5001', WC_ONLY);

      // No statusLabels yet (discovery hasn't run) → readable title-case, not
      // a raw slug and not a clobbered "Payment Pending".
      expect(result!.formattedResponse).toContain('Status: Send For Engravi');
    });

    it('overrides pending→"Payment Received" when date_paid is set (UPI/manual gateway)', async () => {
      // The core production incident: UPI orders stay status=pending after
      // payment until an admin advances them, but date_paid IS set. Never tell
      // a paid customer their payment is pending.
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse({
          ...wcOrder,
          status: 'pending',
          date_paid: '2026-05-21T12:38:28',
        }),
      );

      const result = await service.trackOrder('5001', WC_ONLY);

      expect(result!.formattedResponse).toContain('Status: Payment Received — Awaiting Processing');
      expect(result!.formattedResponse).not.toContain('Payment Pending');
    });

    it('keeps "Payment Pending" for a genuinely unpaid pending order', async () => {
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse({ ...wcOrder, status: 'pending', date_paid: null }),
      );

      const result = await service.trackOrder('5001', WC_ONLY);

      expect(result!.formattedResponse).toContain('Status: Payment Pending');
    });

    it('renders standard statuses via built-in labels (completed → "Completed")', async () => {
      // Regression guard for the old "Delivered" label — WC `completed` is a
      // merchant action, not a confirmed carrier delivery.
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse({ ...wcOrder, status: 'completed' }),
      );

      const result = await service.trackOrder('5001', WC_ONLY);

      expect(result!.formattedResponse).toContain('Status: Completed');
      expect(result!.formattedResponse).not.toContain('Delivered');
    });
  });

  describe('response formatting', () => {
    const WC_ONLY = { woocommerce: TEST_CONFIG.woocommerce };

    it('condenses the verbose payment title and shows a "Paid" line from date_paid', async () => {
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse({
          ...wcOrder,
          payment_method_title: 'Pay with UPI QR Code With No Additional Charges',
          date_paid: '2026-05-21T12:38:28',
        }),
      );

      const result = await service.trackOrder('5001', WC_ONLY);

      // "Paid: ₹1,250.00 · UPI · 21 May 2026"
      expect(result!.formattedResponse).toContain('Paid: ₹1,250.00');
      expect(result!.formattedResponse).toContain('UPI');
      expect(result!.formattedResponse).toContain('21 May 2026');
      expect(result!.formattedResponse).not.toContain('QR Code With No Additional Charges');
    });

    it('renders GST with its label and rate from WC tax_lines', async () => {
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse({
          ...wcOrder,
          tax_lines: [{ label: 'GST', rate_percent: 5, tax_total: '469.40' }],
        }),
      );

      const result = await service.trackOrder('5001', WC_ONLY);

      expect(result!.formattedResponse).toContain('GST (5%): ₹469.40');
      expect(result!.formattedResponse).toContain('Items Subtotal:');
      expect(result!.formattedResponse).toContain('**Order Total: ₹1,250.00**');
    });

    it('does not double-print the rate when the WC label already includes it', async () => {
      // surgicalshoppe's tax-rate label is literally "GST (5%)"; appending the
      // rate again produced "GST (5%) (5%)".
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse({
          ...wcOrder,
          tax_lines: [{ label: 'GST (5%)', rate_percent: 5, tax_total: '411.25' }],
        }),
      );

      const result = await service.trackOrder('5001', WC_ONLY);

      expect(result!.formattedResponse).toContain('GST (5%): ₹411.25');
      expect(result!.formattedResponse).not.toContain('(5%) (5%)');
    });

    it('shows "Shipping: Free" when there is no shipping charge', async () => {
      fetchSpy.mockResolvedValueOnce(mockFetchResponse(wcOrder)); // shipping_total 0.00

      const result = await service.trackOrder('5001', WC_ONLY);
      expect(result!.formattedResponse).toContain('Shipping: Free');
    });

    it('shows "Awaiting payment" for an unpaid pending order', async () => {
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse({ ...wcOrder, status: 'pending', date_paid: null }),
      );

      const result = await service.trackOrder('5001', WC_ONLY);
      expect(result!.formattedResponse).toContain('Payment: Awaiting payment');
    });

    it('renders a cost breakdown when tax/shipping/discount are present', async () => {
      fetchSpy.mockResolvedValueOnce(mockFetchResponse(wcOrder)); // fixture has ₹100 tax

      const result = await service.trackOrder('5001', WC_ONLY);
      expect(result!.formattedResponse).toContain('Subtotal:');
      expect(result!.formattedResponse).toContain('Tax: ₹100');
      expect(result!.formattedResponse).toContain('Total: ₹1,250');
    });

    it('uses an unambiguous order date and drops "× 1" for single-quantity items', async () => {
      fetchSpy.mockResolvedValueOnce(mockFetchResponse(wcOrder));

      const result = await service.trackOrder('5001', WC_ONLY);
      expect(result!.formattedResponse).toContain('Ordered: 1 Apr 2026');
      // Item 2 (gloves) has quantity 1 → no "(×1)" annotation.
      expect(result!.formattedResponse).not.toContain('(×1)');
      // Item 1 (scissors) has quantity 2 → annotated.
      expect(result!.formattedResponse).toContain('(×2)');
    });
  });

  describe('live shipment tracking (NimbusPost)', () => {
    it('attaches NimbusPost tracking to a dispatched order', async () => {
      const npShipment = {
        id: '900',
        order_number: '5001',
        awb_number: 'AWB999',
        courier_name: 'Xpressbees',
        status: 'in transit',
        edd: '2026-06-01',
      };
      fetchSpy
        .mockResolvedValueOnce(mockFetchResponse({ ...wcOrder, status: 'dispatched' })) // WC getOrder
        .mockResolvedValueOnce(mockFetchResponse({ status: true, count: 1, data: [npShipment] })) // NP /shipments
        .mockResolvedValueOnce(
          mockFetchResponse({
            status: true,
            data: {
              ...npShipment,
              history: [{ location: 'Mumbai Hub, MH', event_time: '1779561306', message: 'In Transit' }],
            },
          }),
        ); // NP /shipments/track/900

      const result = await service.trackOrder('5001', {
        woocommerce: TEST_CONFIG.woocommerce,
        nimbuspost: { tenantId: 'ot-tenant-1', apiKey: 'np_unique_key_for_ot_test_123', baseUrl: 'https://ship.nimbuspost.test/api' },
      });

      expect(result!.formattedResponse).toContain('**Shipping Update**');
      expect(result!.formattedResponse).toContain('Carrier: Xpressbees');
      expect(result!.formattedResponse).toContain('Tracking #: AWB999');
      expect(result!.formattedResponse).toContain('Status: In transit');
      expect(result!.formattedResponse).toContain('Mumbai Hub, MH');
      expect(result!.formattedResponse).toContain('Estimated delivery: 1 Jun 2026');
    });

    it('builds a structured card payload with the shipment journey', async () => {
      const npShipment = {
        id: '900',
        order_number: '5001',
        awb_number: 'AWB999',
        courier_name: 'Xpressbees',
        status: 'in transit',
        edd: '2026-06-01',
      };
      fetchSpy
        .mockResolvedValueOnce(
          mockFetchResponse({
            ...wcOrder,
            status: 'dispatched',
            date_paid: '2026-05-21T12:38:28',
            tax_lines: [{ label: 'GST (5%)', rate_percent: 5, tax_total: '100.00' }],
          }),
        )
        .mockResolvedValueOnce(mockFetchResponse({ status: true, count: 1, data: [npShipment] }))
        .mockResolvedValueOnce(
          mockFetchResponse({
            status: true,
            data: {
              ...npShipment,
              history: [
                { status_code: 'IT', location: 'Mumbai Hub, MH', event_time: '1779561306', message: 'In Transit' },
                { status_code: 'PP', location: 'Delhi NCR', event_time: '1779534373', message: 'Picked Up' },
              ],
            },
          }),
        );

      const result = await service.trackOrder('5001', {
        woocommerce: TEST_CONFIG.woocommerce,
        nimbuspost: { tenantId: 'card-t', apiKey: 'np_card_key_123456', baseUrl: 'https://ship.nimbuspost.test/api' },
      });

      const card = result!.card;
      expect(card.orderNumber).toBe('5001');
      expect(card.totals.orderTotal).toBe('₹1,250.00');
      expect(card.totals.taxLines).toEqual([{ label: 'GST (5%)', amount: '₹100.00' }]);
      expect(card.payment.paid).toBe(true);
      expect(card.shipment?.carrier).toBe('Xpressbees');
      expect(card.shipment?.trackingNumber).toBe('AWB999');
      expect(card.shipment?.estimatedDelivery).toBe('1 Jun 2026');
      expect(card.shipment?.events).toHaveLength(2);
      // Most-recent first, with location + a formatted timestamp.
      expect(card.shipment?.events[0]?.message).toBe('In Transit');
      expect(card.shipment?.events[0]?.location).toBe('Mumbai Hub, MH');
      expect(card.shipment?.events[0]?.timestamp).toBeTruthy();
    });

    it('still returns the order summary when the courier lookup fails', async () => {
      fetchSpy
        .mockResolvedValueOnce(mockFetchResponse({ ...wcOrder, status: 'dispatched' })) // WC getOrder
        .mockResolvedValueOnce(mockFetchError(500)); // NP /shipments errors

      const result = await service.trackOrder('5001', {
        woocommerce: TEST_CONFIG.woocommerce,
        nimbuspost: { tenantId: 'ot-tenant-2', apiKey: 'np_unique_key_for_fail_test_456', baseUrl: 'https://ship.nimbuspost.test/api' },
      });

      // Tracking failed soft → no shipment block, but the order summary stands.
      expect(result!.formattedResponse).toContain('Order #5001');
      expect(result!.formattedResponse).not.toContain('Shipping Update');
    });
  });

  describe('trackOrderVerified empty-credential contract', () => {
    // Locks in the needsCredential branch: with no usable credential the
    // service MUST short-circuit before any WooCommerce call. Regression
    // guard for TODO-NEEDS-CRED-BRANCH where stale credentials from prior
    // turns were leaking in via the chat-service lookback.
    it('returns needsCredential when credentials object is empty', async () => {
      const outcome = await service.trackOrderVerified('118946', {}, TEST_CONFIG);
      expect(outcome).toEqual({ kind: 'needsCredential', orderId: '118946' });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('returns needsCredential when both credentials are undefined', async () => {
      const outcome = await service.trackOrderVerified(
        '118946',
        { email: undefined, phone: undefined },
        TEST_CONFIG,
      );
      expect(outcome).toEqual({ kind: 'needsCredential', orderId: '118946' });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('returns needsCredential when both credentials are empty strings', async () => {
      const outcome = await service.trackOrderVerified(
        '118946',
        { email: '', phone: '' },
        TEST_CONFIG,
      );
      expect(outcome).toEqual({ kind: 'needsCredential', orderId: '118946' });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('returns needsCredential when both credentials are whitespace-only', async () => {
      const outcome = await service.trackOrderVerified(
        '118946',
        { email: '   ', phone: '\t\n' },
        TEST_CONFIG,
      );
      expect(outcome).toEqual({ kind: 'needsCredential', orderId: '118946' });
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });
});
