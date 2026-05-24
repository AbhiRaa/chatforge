import crypto from 'node:crypto';
import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from 'vitest';

beforeAll(() => {
  process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
});

import { WooCommerceAdapter, WooCommerceApiError } from '../woocommerce.adapter.js';
import { wcProductSimple, wcProductVariable, wcVariations, wcCategories, wcOrder } from './fixtures/woocommerce.js';

const TEST_CONFIG = {
  url: 'https://test-store.example.com',
  consumerKey: 'ck_test',
  consumerSecret: 'cs_test',
  rateLimit: 1000, // effectively no throttle in tests
};

function mockFetchResponse(data: unknown, headers: Record<string, string> = {}) {
  const headersObj = new Headers(headers);
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    json: () => Promise.resolve(data),
    text: () => Promise.resolve(JSON.stringify(data)),
    headers: headersObj,
  } as unknown as Response;
}

function mockFetchError(status: number, body: string = '') {
  return {
    ok: false,
    status,
    statusText: 'Error',
    json: () => Promise.resolve({}),
    text: () => Promise.resolve(body),
    headers: new Headers(),
  } as unknown as Response;
}

describe('WooCommerceAdapter', () => {
  let adapter: WooCommerceAdapter;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let fetchSpy: any;

  beforeEach(() => {
    adapter = new WooCommerceAdapter(TEST_CONFIG);
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getProducts', () => {
    it('fetches products with pagination headers', async () => {
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse([wcProductSimple], {
          'x-wp-total': '1',
          'x-wp-totalpages': '1',
        }),
      );

      const result = await adapter.getProducts(1, 20);

      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.totalPages).toBe(1);
      expect(result.page).toBe(1);
      expect(result.perPage).toBe(20);

      const product = result.items[0]!;
      expect(product.name).toBe('Surgical Scissors - Sharp/Blunt 14cm');
      expect(product.price).toBe(450);
      expect(product.stockStatus).toBe('in_stock');
      expect(product.onSale).toBe(true);
      expect(product.categories).toHaveLength(2);
    });

    it('maps simple product correctly', async () => {
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse([wcProductSimple], {
          'x-wp-total': '1',
          'x-wp-totalpages': '1',
        }),
      );

      const result = await adapter.getProducts(1, 20);
      const product = result.items[0]!;

      expect(product.type).toBe('simple');
      expect(product.sku).toBe('SS-SB-14');
      expect(product.regularPrice).toBe(500);
      expect(product.salePrice).toBe(450);
      expect(product.description).toBe('High-quality stainless steel surgical scissors. Suitable for general surgical procedures.');
      expect(product.description).not.toContain('<p>');
      expect(product.attributes['Material']).toBe('Stainless Steel');
    });

    it('maps variable product with variants', async () => {
      // First call: get products list
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse([wcProductVariable], {
          'x-wp-total': '1',
          'x-wp-totalpages': '1',
        }),
      );
      // Second call: get variations
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse(wcVariations),
      );

      const result = await adapter.getProducts(1, 20);
      const product = result.items[0]!;

      expect(product.type).toBe('variable');
      expect(product.variants).toHaveLength(4);
      expect(product.variants[0]!.attributes['Size']).toBe('Small');
      expect(product.variants[3]!.stockStatus).toBe('out_of_stock');
    });
  });

  describe('getProduct', () => {
    it('fetches a single product by ID', async () => {
      fetchSpy.mockResolvedValueOnce(mockFetchResponse(wcProductSimple));

      const product = await adapter.getProduct('101');

      expect(product.id).toBe('101');
      expect(product.sourceId).toBe('101');
      expect(product.name).toBe('Surgical Scissors - Sharp/Blunt 14cm');
    });
  });

  describe('searchProducts', () => {
    it('searches products by query', async () => {
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse([wcProductSimple]),
      );

      const products = await adapter.searchProducts('scissors');

      expect(products).toHaveLength(1);
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('search=scissors'),
        expect.any(Object),
      );
    });
  });

  describe('getCategories', () => {
    it('fetches all categories with pagination', async () => {
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse(wcCategories, { 'x-wp-totalpages': '1' }),
      );

      const categories = await adapter.getCategories();

      expect(categories).toHaveLength(3);
      expect(categories[0]!.name).toBe('Surgical Instruments');
      expect(categories[1]!.parentId).toBe('10');
      expect(categories[2]!.count).toBe(8);
    });
  });

  describe('getOrder', () => {
    it('fetches order by ID', async () => {
      fetchSpy.mockResolvedValueOnce(mockFetchResponse(wcOrder));

      const order = await adapter.getOrder('5001');

      expect(order).not.toBeNull();
      expect(order!.orderNumber).toBe('5001');
      expect(order!.status).toBe('processing');
      expect(order!.total).toBe(1250);
      expect(order!.lineItems).toHaveLength(2);
      expect(order!.customerEmail).toBe('rahul@cityhospital.in');
      expect(order!.customerName).toBe('Rahul Sharma');
    });

    it('returns null for 404', async () => {
      fetchSpy.mockResolvedValueOnce(mockFetchError(404, 'Not found'));

      const order = await adapter.getOrder('99999');
      expect(order).toBeNull();
    });

    it('passes a custom status through verbatim (no clobber to pending)', async () => {
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse({ ...wcOrder, status: 'send-for-engravi' }),
      );

      const order = await adapter.getOrder('5001');
      expect(order!.status).toBe('send-for-engravi');
    });

    it('maps line-item display meta to options, excluding hidden/internal', async () => {
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse({
          ...wcOrder,
          line_items: [
            {
              ...wcOrder.line_items[0],
              meta_data: [
                {
                  key: 'engraving-name',
                  value: 'x',
                  display_key: 'Free Personalized Engraving',
                  display_value: 'ANIRUDDHA KABRA',
                },
                { key: '_reduced_stock', value: '2', display_key: '_reduced_stock', display_value: '2' },
                {
                  key: 'consent',
                  value: 'yes',
                  display_key: 'Engraving Consent[hidden]',
                  display_value: 'yes',
                },
              ],
            },
          ],
        }),
      );

      const order = await adapter.getOrder('5001');
      expect(order!.lineItems[0]!.options).toEqual([
        { label: 'Free Personalized Engraving', value: 'ANIRUDDHA KABRA' },
      ]);
    });

    it('maps date_paid onto datePaid', async () => {
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse({ ...wcOrder, status: 'pending', date_paid: '2026-05-21T12:38:28' }),
      );

      const order = await adapter.getOrder('5001');
      expect(order!.status).toBe('pending');
      expect(order!.datePaid).toBe('2026-05-21T12:38:28');
    });
  });

  describe('getOrderStatuses', () => {
    it('returns slug + display-name pairs from /reports/orders/totals', async () => {
      fetchSpy.mockResolvedValueOnce(
        mockFetchResponse([
          { slug: 'pending', name: 'Pending payment', total: 12 },
          { slug: 'send-for-engravi', name: 'Sent for Engraving', total: 46 },
          { slug: 'completed', name: 'Completed', total: 20747 },
        ]),
      );

      const statuses = await adapter.getOrderStatuses();

      expect(statuses).toEqual([
        { slug: 'pending', name: 'Pending payment' },
        { slug: 'send-for-engravi', name: 'Sent for Engraving' },
        { slug: 'completed', name: 'Completed' },
      ]);
    });
  });

  describe('error handling', () => {
    it('throws WooCommerceApiError on 4xx without retrying', async () => {
      fetchSpy.mockResolvedValue(mockFetchError(401, 'Unauthorized'));

      await expect(adapter.getProduct('1')).rejects.toThrow(WooCommerceApiError);
      // 4xx errors should NOT be retried
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('retries on 5xx errors then succeeds', async () => {
      // Use a zero-delay adapter for test speed
      const fastAdapter = new WooCommerceAdapter({ ...TEST_CONFIG, rateLimit: 10000 });

      fetchSpy
        .mockResolvedValueOnce(mockFetchError(500, 'Server error'))
        .mockResolvedValueOnce(mockFetchResponse(wcProductSimple));

      const product = await fastAdapter.getProduct('101');
      expect(product.name).toBe('Surgical Scissors - Sharp/Blunt 14cm');
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('authentication', () => {
    it('sends Basic auth header by default', async () => {
      fetchSpy.mockResolvedValueOnce(mockFetchResponse(wcProductSimple));

      await adapter.getProduct('101');

      const expectedAuth = 'Basic ' + Buffer.from('ck_test:cs_test').toString('base64');
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: expect.objectContaining({ Authorization: expectedAuth }),
        }),
      );
    });

    it('does not send Content-Type header on GET requests', async () => {
      fetchSpy.mockResolvedValueOnce(mockFetchResponse(wcProductSimple));

      await adapter.getProduct('101');

      const callHeaders = fetchSpy.mock.calls[0]![1]!.headers as Record<string, string>;
      expect(callHeaders['Content-Type']).toBeUndefined();
    });

    it('always uses Basic auth header even if authMethod "query" is passed (backward compat)', async () => {
      const queryAdapter = new WooCommerceAdapter({
        ...TEST_CONFIG,
        authMethod: 'query',
      });

      fetchSpy.mockResolvedValueOnce(mockFetchResponse(wcProductSimple));

      await queryAdapter.getProduct('101');

      const expectedAuth = 'Basic ' + Buffer.from('ck_test:cs_test').toString('base64');
      const callHeaders = fetchSpy.mock.calls[0]![1]!.headers as Record<string, string>;
      expect(callHeaders['Authorization']).toBe(expectedAuth);

      // URL should NOT contain credentials as query params
      const calledUrl = fetchSpy.mock.calls[0]![0] as string;
      expect(calledUrl).not.toContain('consumer_key');
      expect(calledUrl).not.toContain('consumer_secret');
    });
  });

  describe('encrypted consumerSecret', () => {
    it('decrypts an encrypted consumerSecret and sends plaintext credentials in Basic auth', async () => {
      const { encrypt } = await import('../../../lib/encryption.js');
      const encryptedAdapter = new WooCommerceAdapter({
        ...TEST_CONFIG,
        consumerSecret: encrypt('cs_real_secret_value'),
      });

      fetchSpy.mockResolvedValueOnce(mockFetchResponse(wcProductSimple));

      await encryptedAdapter.getProduct('101');

      const expectedAuth = 'Basic ' + Buffer.from('ck_test:cs_real_secret_value').toString('base64');
      const callHeaders = fetchSpy.mock.calls[0]![1]!.headers as Record<string, string>;
      expect(callHeaders['Authorization']).toBe(expectedAuth);
    });

    it('accepts a plaintext consumerSecret for backward compatibility', async () => {
      // TEST_CONFIG.consumerSecret is plaintext 'cs_test' — adapter should not attempt decryption.
      fetchSpy.mockResolvedValueOnce(mockFetchResponse(wcProductSimple));
      await adapter.getProduct('101');

      const expectedAuth = 'Basic ' + Buffer.from('ck_test:cs_test').toString('base64');
      const callHeaders = fetchSpy.mock.calls[0]![1]!.headers as Record<string, string>;
      expect(callHeaders['Authorization']).toBe(expectedAuth);
    });
  });
});
