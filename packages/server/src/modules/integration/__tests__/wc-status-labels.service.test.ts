import crypto from 'node:crypto';
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';

import { encrypt } from '../../../lib/encryption.js';

beforeAll(() => {
  process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
});

const mockTenantFindUnique = vi.fn();
const mockTenantUpdate = vi.fn();
const mockApiKeyFindMany = vi.fn();
const mockRedisDel = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    tenant: {
      findUnique: mockTenantFindUnique,
      update: mockTenantUpdate,
    },
    apiKey: { findMany: mockApiKeyFindMany },
  }),
}));

vi.mock('../../../config/redis.js', () => ({
  getRedis: () => ({ del: mockRedisDel }),
}));

import { WcStatusLabelsService } from '../wc-status-labels.service.js';

const TENANT_ID = 'tenant-1';
const WOO = {
  url: 'https://test-store.example.com',
  consumerKey: 'ck_test_key_123',
  consumerSecret: 'cs_test_secret_123',
};

// 4xx fails fast — the adapter only retries 5xx/network errors, so this
// avoids the multi-second exponential-backoff path on the failure tests.
function authFailResponse() {
  return {
    ok: false,
    status: 401,
    statusText: 'Unauthorized',
    json: () => Promise.resolve({ message: 'invalid credentials' }),
    text: () => Promise.resolve('invalid credentials'),
    headers: new Headers(),
  } as unknown as Response;
}

function totalsResponse() {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    json: () =>
      Promise.resolve([
        { slug: 'pending', name: 'Pending payment', total: 3 },
        { slug: 'send-for-engravi', name: 'Sent for Engraving', total: 46 },
      ]),
    text: () => Promise.resolve(''),
    headers: new Headers(),
  } as unknown as Response;
}

describe('WcStatusLabelsService', () => {
  let service: WcStatusLabelsService;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let fetchSpy: any;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new WcStatusLabelsService();
    fetchSpy = vi.spyOn(globalThis, 'fetch');
    mockApiKeyFindMany.mockResolvedValue([]); // no cache entries to flush
    mockTenantUpdate.mockResolvedValue({});
  });

  it('discovers labels and persists them keyed by WC status slug', async () => {
    mockTenantFindUnique.mockResolvedValue({ id: TENANT_ID, config: { woocommerce: WOO } });
    fetchSpy.mockResolvedValueOnce(totalsResponse());

    const labels = await service.discoverOrThrow(TENANT_ID, WOO);

    expect(labels).toEqual({
      pending: 'Pending payment',
      'send-for-engravi': 'Sent for Engraving',
    });
    const persisted = mockTenantUpdate.mock.calls[0]![0].data.config.woocommerce;
    expect(persisted.statusLabels).toEqual(labels);
    expect(typeof persisted.statusLabelsUpdatedAt).toBe('string');
  });

  it('preserves the encrypted consumerSecret and sibling config keys on write', async () => {
    // The read-modify-write must never touch credential fields — a regression
    // here would corrupt the encrypted secret and break all WC calls.
    const encryptedSecret = encrypt('cs_real_secret_value');
    mockTenantFindUnique.mockResolvedValue({
      id: TENANT_ID,
      config: {
        botName: 'ShoppeBot',
        woocommerce: { ...WOO, consumerSecret: encryptedSecret },
        integrations: { webhookSourceName: 'shoppe' },
      },
    });
    fetchSpy.mockResolvedValueOnce(totalsResponse());

    await service.discoverOrThrow(TENANT_ID, WOO);

    const writtenConfig = mockTenantUpdate.mock.calls[0]![0].data.config;
    expect(writtenConfig.botName).toBe('ShoppeBot');
    expect(writtenConfig.integrations).toEqual({ webhookSourceName: 'shoppe' });
    expect(writtenConfig.woocommerce.consumerSecret).toBe(encryptedSecret);
    expect(writtenConfig.woocommerce.statusLabels['send-for-engravi']).toBe('Sent for Engraving');
  });

  it('flushes the tenant API-key cache after persisting', async () => {
    mockTenantFindUnique.mockResolvedValue({ id: TENANT_ID, config: { woocommerce: WOO } });
    mockApiKeyFindMany.mockResolvedValue([{ keyHash: 'abc123' }]);
    fetchSpy.mockResolvedValueOnce(totalsResponse());

    await service.discoverOrThrow(TENANT_ID, WOO);

    expect(mockApiKeyFindMany).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID },
      select: { keyHash: true },
    });
    expect(mockRedisDel).toHaveBeenCalledWith('tenant:keyhash:abc123');
  });

  it('discover() swallows fetch failures (fire-and-forget never throws)', async () => {
    mockTenantFindUnique.mockResolvedValue({ id: TENANT_ID, config: { woocommerce: WOO } });
    fetchSpy.mockResolvedValue(authFailResponse());

    await expect(service.discover(TENANT_ID, WOO)).resolves.toBeUndefined();
    expect(mockTenantUpdate).not.toHaveBeenCalled();
  });

  it('discoverOrThrow() propagates fetch failures (admin refresh path)', async () => {
    mockTenantFindUnique.mockResolvedValue({ id: TENANT_ID, config: { woocommerce: WOO } });
    fetchSpy.mockResolvedValue(authFailResponse());

    await expect(service.discoverOrThrow(TENANT_ID, WOO)).rejects.toThrow();
  });

  it('refreshIfStale() is a no-op when labels were updated < 24h ago', async () => {
    const recent = new Date(Date.now() - 60 * 60 * 1000).toISOString(); // 1h ago
    service.refreshIfStale({ tenantId: TENANT_ID, woocommerce: WOO, updatedAt: recent });

    // Synchronous guard: no discovery scheduled, so no fetch.
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
