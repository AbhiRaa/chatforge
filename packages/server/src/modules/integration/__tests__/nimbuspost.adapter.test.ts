import crypto from 'node:crypto';
import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from 'vitest';

import { encrypt } from '../../../lib/encryption.js';
import { NimbusPostAdapter, __clearNimbusShipmentCache } from '../nimbuspost.adapter.js';

beforeAll(() => {
  process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
});

const BASE = 'https://ship.nimbuspost.test/api';

function shipment(overrides: Record<string, unknown> = {}) {
  return {
    id: '81555113',
    order_id: '165925633',
    order_number: '119904',
    awb_number: '14227860022226',
    courier_name: 'Xpressbees',
    status: 'in transit',
    edd: '2026-05-31',
    ...overrides,
  };
}

function listResponse(items: unknown[], count = items.length) {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve({ status: true, count, data: items }),
  } as unknown as Response;
}

function trackResponse(data: Record<string, unknown>) {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve({ status: true, data }),
  } as unknown as Response;
}

describe('NimbusPostAdapter', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let fetchSpy: any;

  beforeEach(() => {
    vi.restoreAllMocks();
    __clearNimbusShipmentCache();
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    __clearNimbusShipmentCache();
  });

  function adapter(apiKey = 'np_test_key_1234567890', tenantId = 'tenant-np-test') {
    return new NimbusPostAdapter({ tenantId, apiKey, baseUrl: BASE });
  }

  it('resolves order number → shipment → live tracking', async () => {
    fetchSpy
      .mockResolvedValueOnce(listResponse([shipment()])) // GET /shipments?page=1
      .mockResolvedValueOnce(
        trackResponse({
          ...shipment(),
          history: [
            { status_code: 'IT', location: 'Bengaluru Hub, KA', event_time: '1779561306', message: 'In Transit' },
            { status_code: 'PP', location: 'Delhi NCR', event_time: '1779534373', message: 'Picked Up' },
          ],
        }),
      ); // GET /shipments/track/81555113

    const tracking = await adapter().trackByOrderId('119904');

    expect(tracking).not.toBeNull();
    expect(tracking!.trackingNumber).toBe('14227860022226');
    expect(tracking!.carrier).toBe('Xpressbees');
    expect(tracking!.status).toBe('In transit');
    expect(tracking!.estimatedDelivery).toBe('31 May 2026');
    expect(tracking!.currentLocation).toBe('Bengaluru Hub, KA'); // latest scan (history[0])

    // Second call hit the track endpoint with the shipment id, not the AWB.
    expect(fetchSpy.mock.calls[1][0]).toContain('/shipments/track/81555113');
  });

  it('returns null when the order has no NimbusPost shipment', async () => {
    fetchSpy.mockResolvedValueOnce(listResponse([shipment({ order_number: '999999' })]));

    const tracking = await adapter().trackByOrderId('119904');
    expect(tracking).toBeNull();
  });

  it('treats a NimbusPost "new" order (no AWB/movement) as no tracking', async () => {
    fetchSpy
      .mockResolvedValueOnce(listResponse([shipment({ status: 'new' })]))
      .mockResolvedValueOnce(trackResponse({ ...shipment({ status: 'new', awb_number: '' }) }));

    const tracking = await adapter().trackByOrderId('119904');
    expect(tracking).toBeNull();
  });

  it('maps friendly status labels', async () => {
    fetchSpy
      .mockResolvedValueOnce(listResponse([shipment({ status: 'booked' })]))
      .mockResolvedValueOnce(trackResponse({ ...shipment({ status: 'booked' }), history: [] }));

    const tracking = await adapter().trackByOrderId('119904');
    expect(tracking!.status).toBe('Booked — awaiting pickup');
  });

  it('sends the decrypted API key in the NP-API-KEY header', async () => {
    fetchSpy.mockResolvedValueOnce(listResponse([])); // empty list, lookup ends

    const encrypted = encrypt('np_real_secret_key_value');
    await new NimbusPostAdapter({ tenantId: 'tenant-enc', apiKey: encrypted, baseUrl: BASE }).trackByOrderId('119904');

    const headers = fetchSpy.mock.calls[0][1].headers as Record<string, string>;
    expect(headers['NP-API-KEY']).toBe('np_real_secret_key_value');
  });

  it('isolates the cache by tenantId even when two tenants share an API key', async () => {
    const SHARED_KEY = 'shared_np_key_1234567890';

    // Tenant A populates its cache.
    fetchSpy
      .mockResolvedValueOnce(listResponse([shipment({ order_number: '5001', id: 'A1' })]))
      .mockResolvedValueOnce(trackResponse({ ...shipment({ order_number: '5001', id: 'A1' }), history: [] }));
    await new NimbusPostAdapter({ tenantId: 'A', apiKey: SHARED_KEY, baseUrl: BASE }).trackByOrderId('5001');

    // Tenant B with the SAME key must NOT read A's cache — it pages its own list.
    fetchSpy
      .mockResolvedValueOnce(listResponse([shipment({ order_number: '5001', id: 'B1' })]))
      .mockResolvedValueOnce(trackResponse({ ...shipment({ order_number: '5001', id: 'B1' }), history: [] }));
    const before = fetchSpy.mock.calls.length;
    await new NimbusPostAdapter({ tenantId: 'B', apiKey: SHARED_KEY, baseUrl: BASE }).trackByOrderId('5001');
    const after = fetchSpy.mock.calls.length;

    expect(after - before).toBe(2); // B fetched its own list+track; it did not reuse A's cache
    expect(fetchSpy.mock.calls[before][0]).toContain('/shipments?page=1');
  });

  it('pages the shipments list until the order is found', async () => {
    // 50 on page 1 (none match) forces a page-2 fetch where the order lives.
    const page1 = Array.from({ length: 50 }, (_, i) => shipment({ order_number: `1190${i}`, id: `p1-${i}` }));
    fetchSpy
      .mockResolvedValueOnce(listResponse(page1, 60))
      .mockResolvedValueOnce(listResponse([shipment()], 60)) // page 2 has 119904
      .mockResolvedValueOnce(trackResponse({ ...shipment(), history: [] }));

    const tracking = await adapter().trackByOrderId('119904');
    expect(tracking!.trackingNumber).toBe('14227860022226');
    expect(fetchSpy.mock.calls[0][0]).toContain('page=1');
    expect(fetchSpy.mock.calls[1][0]).toContain('page=2');
  });
});
