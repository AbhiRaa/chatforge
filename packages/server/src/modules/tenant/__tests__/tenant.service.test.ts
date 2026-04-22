import crypto from 'node:crypto';
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';

beforeAll(() => {
  process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
});

const mockTenantCreate = vi.fn();
const mockTenantFindUnique = vi.fn();
const mockTenantFindMany = vi.fn();
const mockTenantUpdate = vi.fn();
const mockTenantDelete = vi.fn();
const mockRefreshTokenDeleteMany = vi.fn();
const mockApiKeyFindMany = vi.fn();
const mockUserFindMany = vi.fn();
const mockTransaction = vi.fn();
const mockRedisDel = vi.fn();
const mockSend = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    tenant: {
      create: mockTenantCreate,
      findUnique: mockTenantFindUnique,
      findMany: mockTenantFindMany,
      update: mockTenantUpdate,
      delete: mockTenantDelete,
    },
    refreshToken: { deleteMany: mockRefreshTokenDeleteMany },
    apiKey: { findMany: mockApiKeyFindMany },
    user: { findMany: mockUserFindMany },
    $transaction: mockTransaction,
  }),
}));

vi.mock('../../../config/redis.js', () => ({
  getRedis: () => ({
    del: mockRedisDel,
  }),
}));

vi.mock('../../email/email.module.js', () => ({
  getEmailProvider: () => ({
    name: 'mock',
    send: (...args: unknown[]) => mockSend(...args),
  }),
}));

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    EMAIL_FROM_ADDRESS: 'noreply@chatforge.dev',
    EMAIL_DOMAIN: 'mail.chatforge.dev',
  }),
}));

vi.mock('@chatforge/core', async () => {
  const actual = await vi.importActual('@chatforge/core');
  return {
    ...actual,
    generateId: () => 'generated-id',
  };
});

import { TenantService } from '../tenant.service.js';

describe('TenantService', () => {
  let service: TenantService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new TenantService();
  });

  describe('create', () => {
    it('should create a tenant with legacy API key by default', async () => {
      mockTenantFindUnique.mockResolvedValue(null);
      mockTenantCreate.mockResolvedValue({
        id: 'generated-id',
        name: 'Test Store',
        slug: 'test-store',
        domain: undefined,
        apiKey: 'cf_somehex',
        apiKeyHash: 'somehash',
      });

      const result = await service.create({ name: 'Test Store', slug: 'test-store' });

      expect(mockTenantFindUnique).toHaveBeenCalledWith({ where: { slug: 'test-store' } });
      expect(mockTenantCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          id: 'generated-id',
          name: 'Test Store',
          slug: 'test-store',
        }),
      });
      expect(result).toBeDefined();
    });

    it('should skip legacy key when skipLegacyKey is true', async () => {
      mockTenantFindUnique.mockResolvedValue(null);
      mockTenantCreate.mockResolvedValue({
        id: 'generated-id',
        name: 'Test Store',
        slug: 'test-store',
        apiKey: null,
        apiKeyHash: null,
      });

      const result = await service.create({ name: 'Test Store', slug: 'test-store' }, { skipLegacyKey: true });

      expect(mockTenantCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          apiKey: null,
          apiKeyHash: null,
        }),
      });
      expect(result.apiKey).toBeNull();
    });

    it('should throw 409 when slug already exists', async () => {
      mockTenantFindUnique.mockResolvedValue({ id: 'existing', slug: 'test-store' });

      await expect(
        service.create({ name: 'Test', slug: 'test-store' }),
      ).rejects.toThrow('Tenant with slug "test-store" already exists');
    });
  });

  describe('getById', () => {
    it('should return tenant when found', async () => {
      const tenant = { id: 'tenant-1', name: 'Test Store' };
      mockTenantFindUnique.mockResolvedValue(tenant);

      const result = await service.getById('tenant-1');

      expect(mockTenantFindUnique).toHaveBeenCalledWith({ where: { id: 'tenant-1' } });
      expect(result).toEqual(tenant);
    });

    it('should throw 404 when tenant not found', async () => {
      mockTenantFindUnique.mockResolvedValue(null);

      await expect(service.getById('nonexistent')).rejects.toThrow('Tenant not found');
    });
  });

  describe('list', () => {
    it('should return all tenants ordered by createdAt desc', async () => {
      const tenants = [
        { id: 'tenant-2', name: 'Store 2' },
        { id: 'tenant-1', name: 'Store 1' },
      ];
      mockTenantFindMany.mockResolvedValue(tenants);

      const result = await service.list();

      expect(mockTenantFindMany).toHaveBeenCalledWith({ orderBy: { createdAt: 'desc' } });
      expect(result).toEqual(tenants);
    });
  });

  describe('update', () => {
    it('should update tenant fields', async () => {
      mockTenantFindUnique.mockResolvedValue({ id: 'tenant-1', name: 'Old Name' });
      mockTenantUpdate.mockResolvedValue({ id: 'tenant-1', name: 'New Name' });

      const result = await service.update('tenant-1', { name: 'New Name' });

      expect(mockTenantUpdate).toHaveBeenCalledWith({
        where: { id: 'tenant-1' },
        data: { name: 'New Name', domain: undefined, settings: undefined, config: undefined },
      });
      expect(result.name).toBe('New Name');
    });

    it('should throw 404 when tenant not found', async () => {
      mockTenantFindUnique.mockResolvedValue(null);

      await expect(service.update('nonexistent', { name: 'Test' })).rejects.toThrow('Tenant not found');
    });

    it('should reject garbage config.woocommerce with 400', async () => {
      mockTenantFindUnique.mockResolvedValue({ id: 'tenant-1', config: {}, settings: {} });

      await expect(
        service.update('tenant-1', { config: { woocommerce: 'garbage' as unknown as Record<string, unknown> } }),
      ).rejects.toThrow('Invalid WooCommerce config');
      expect(mockTenantUpdate).not.toHaveBeenCalled();
    });

    it('should reject config.woocommerce with missing fields', async () => {
      mockTenantFindUnique.mockResolvedValue({ id: 'tenant-1', config: {}, settings: {} });

      await expect(
        service.update('tenant-1', {
          config: { woocommerce: { url: 'not-a-url', consumerKey: 'x', consumerSecret: 'y' } },
        }),
      ).rejects.toThrow('Invalid WooCommerce config');
      expect(mockTenantUpdate).not.toHaveBeenCalled();
    });

    it('should accept a valid WooCommerce config', async () => {
      mockTenantFindUnique.mockResolvedValue({ id: 'tenant-1', config: {}, settings: {} });
      mockTenantUpdate.mockResolvedValue({ id: 'tenant-1' });

      await service.update('tenant-1', {
        config: {
          woocommerce: {
            url: 'https://store.example.com',
            consumerKey: 'ck_1234567890abcdef',
            consumerSecret: 'cs_1234567890abcdef',
          },
        },
      });

      expect(mockTenantUpdate).toHaveBeenCalled();
      const call = mockTenantUpdate.mock.calls[0]![0];
      expect((call.data.config as Record<string, unknown>)['woocommerce']).toMatchObject({
        url: 'https://store.example.com',
        consumerKey: 'ck_1234567890abcdef',
      });
    });

    it('encrypts plaintext consumerSecret before persisting', async () => {
      mockTenantFindUnique.mockResolvedValue({ id: 'tenant-1', config: {}, settings: {} });
      mockTenantUpdate.mockResolvedValue({ id: 'tenant-1' });
      const { decrypt, isEncrypted } = await import('../../../lib/encryption.js');

      await service.update('tenant-1', {
        config: {
          woocommerce: {
            url: 'https://store.example.com',
            consumerKey: 'ck_1234567890abcdef',
            consumerSecret: 'cs_1234567890abcdef',
          },
        },
      });

      const call = mockTenantUpdate.mock.calls[0]![0];
      const persistedWoo = (call.data.config as Record<string, unknown>)['woocommerce'] as Record<
        string,
        unknown
      >;
      expect(persistedWoo['consumerKey']).toBe('ck_1234567890abcdef');
      expect(persistedWoo['consumerSecret']).not.toBe('cs_1234567890abcdef');
      expect(isEncrypted(persistedWoo['consumerSecret'] as string)).toBe(true);
      expect(decrypt(persistedWoo['consumerSecret'] as string)).toBe('cs_1234567890abcdef');
    });

    it('does not double-encrypt an already-encrypted consumerSecret (idempotent)', async () => {
      mockTenantFindUnique.mockResolvedValue({ id: 'tenant-1', config: {}, settings: {} });
      mockTenantUpdate.mockResolvedValue({ id: 'tenant-1' });
      const { encrypt } = await import('../../../lib/encryption.js');
      const alreadyEncrypted = encrypt('cs_1234567890abcdef');

      await service.update('tenant-1', {
        config: {
          woocommerce: {
            url: 'https://store.example.com',
            consumerKey: 'ck_1234567890abcdef',
            consumerSecret: alreadyEncrypted,
          },
        },
      });

      const call = mockTenantUpdate.mock.calls[0]![0];
      const persistedWoo = (call.data.config as Record<string, unknown>)['woocommerce'] as Record<
        string,
        unknown
      >;
      expect(persistedWoo['consumerSecret']).toBe(alreadyEncrypted);
    });

    it('should reject invalid integrations.webhookSourceName with 400', async () => {
      mockTenantFindUnique.mockResolvedValue({ id: 'tenant-1', config: {}, settings: {} });

      await expect(
        service.update('tenant-1', {
          config: { integrations: { webhookSourceName: 'Has Space!' } },
        }),
      ).rejects.toThrow('Invalid integrations config');
      expect(mockTenantUpdate).not.toHaveBeenCalled();
    });

    it('should accept a valid integrations.webhookSourceName', async () => {
      mockTenantFindUnique.mockResolvedValue({ id: 'tenant-1', config: {}, settings: {} });
      mockTenantUpdate.mockResolvedValue({ id: 'tenant-1' });

      await service.update('tenant-1', {
        config: { integrations: { webhookSourceName: 'acme' } },
      });

      expect(mockTenantUpdate).toHaveBeenCalled();
      const call = mockTenantUpdate.mock.calls[0]![0];
      expect(
        ((call.data.config as Record<string, unknown>)['integrations'] as Record<string, unknown>)[
          'webhookSourceName'
        ],
      ).toBe('acme');
    });

    it('should accept config.woocommerce = null (disconnect)', async () => {
      mockTenantFindUnique.mockResolvedValue({
        id: 'tenant-1',
        config: { woocommerce: { url: 'https://old.example.com', consumerKey: 'ck_x', consumerSecret: 'cs_x' } },
        settings: {},
      });
      mockTenantUpdate.mockResolvedValue({ id: 'tenant-1' });

      await service.update('tenant-1', { config: { woocommerce: null } });

      expect(mockTenantUpdate).toHaveBeenCalled();
      const call = mockTenantUpdate.mock.calls[0]![0];
      expect((call.data.config as Record<string, unknown>)['woocommerce']).toBeNull();
    });
  });

  describe('softDelete', () => {
    beforeEach(() => {
      mockApiKeyFindMany.mockResolvedValue([]);
      mockUserFindMany.mockResolvedValue([]);
      mockRedisDel.mockResolvedValue(0);
      mockSend.mockResolvedValue({ messageId: 'm-1', provider: 'mock' });
      mockTransaction.mockImplementation(async (ops: Promise<unknown>[]) =>
        Promise.all(ops),
      );
    });

    it('sets deletedAt and returns purgeAt 7 days out', async () => {
      mockTenantFindUnique.mockResolvedValueOnce({ id: 't1', slug: 'acme', deletedAt: null });
      mockTenantUpdate.mockResolvedValueOnce({
        id: 't1',
        name: 'Acme',
        slug: 'acme',
        deletedAt: new Date(),
      });
      mockRefreshTokenDeleteMany.mockResolvedValueOnce({ count: 2 });

      const result = await service.softDelete('t1', 'user-owner');
      expect(result.id).toBe('t1');
      expect(result.deletedAt).toBeInstanceOf(Date);
      const diff = result.purgeAt.getTime() - result.deletedAt.getTime();
      expect(diff).toBe(7 * 24 * 60 * 60 * 1000);
    });

    it('preserves the actor owner\'s session (deletes every OTHER user\'s refresh tokens)', async () => {
      mockTenantFindUnique.mockResolvedValueOnce({ id: 't1', slug: 'acme', deletedAt: null });
      mockTenantUpdate.mockResolvedValueOnce({
        id: 't1',
        name: 'Acme',
        slug: 'acme',
        deletedAt: new Date(),
      });
      mockRefreshTokenDeleteMany.mockResolvedValueOnce({ count: 3 });

      await service.softDelete('t1', 'user-owner');

      expect(mockRefreshTokenDeleteMany).toHaveBeenCalledWith({
        where: {
          user: { tenantId: 't1' },
          userId: { not: 'user-owner' },
        },
      });
    });

    it('rejects soft-delete on an already-deleted tenant with 409', async () => {
      mockTenantFindUnique.mockResolvedValueOnce({
        id: 't1',
        slug: 'acme',
        deletedAt: new Date(),
      });
      await expect(service.softDelete('t1', 'u1')).rejects.toMatchObject({
        statusCode: 409,
        code: 'TENANT_ALREADY_DELETED',
      });
    });

    it('throws 404 when tenant not found', async () => {
      mockTenantFindUnique.mockResolvedValueOnce(null);
      await expect(service.softDelete('nope', 'u1')).rejects.toMatchObject({
        statusCode: 404,
        code: 'TENANT_NOT_FOUND',
      });
    });

    it('flushes Redis cache for every API key of the tenant', async () => {
      mockTenantFindUnique.mockResolvedValueOnce({ id: 't1', slug: 'acme', deletedAt: null });
      mockTenantUpdate.mockResolvedValueOnce({
        id: 't1',
        name: 'Acme',
        slug: 'acme',
        deletedAt: new Date(),
      });
      mockRefreshTokenDeleteMany.mockResolvedValueOnce({ count: 0 });
      mockApiKeyFindMany.mockResolvedValueOnce([
        { keyHash: 'hash1' },
        { keyHash: 'hash2' },
      ]);

      await service.softDelete('t1', 'u1');

      expect(mockRedisDel).toHaveBeenCalledWith(
        'tenant:keyhash:hash1',
        'tenant:keyhash:hash2',
      );
    });

    it('sends a deletion email to every owner of the tenant', async () => {
      mockTenantFindUnique.mockResolvedValueOnce({ id: 't1', slug: 'acme', deletedAt: null });
      mockTenantUpdate.mockResolvedValueOnce({
        id: 't1',
        name: 'Acme',
        slug: 'acme',
        config: {},
        deletedAt: new Date(),
      });
      mockRefreshTokenDeleteMany.mockResolvedValueOnce({ count: 0 });
      mockUserFindMany.mockResolvedValueOnce([
        { email: 'a@acme.com', name: 'A' },
        { email: 'b@acme.com', name: 'B' },
      ]);

      await service.softDelete('t1', 'u1');

      expect(mockSend).toHaveBeenCalledTimes(2);
      expect(mockSend.mock.calls[0]![0]).toMatchObject({
        to: { email: 'a@acme.com' },
        subject: expect.stringContaining('Acme'),
        tags: ['workspace-deletion-scheduled'],
      });
      // Admin-kind sender stays ChatForge-branded
      expect(mockSend.mock.calls[0]![0].from).toMatchObject({
        name: 'ChatForge',
      });
    });

    it('does not fail soft-delete when email delivery throws', async () => {
      mockTenantFindUnique.mockResolvedValueOnce({ id: 't1', slug: 'acme', deletedAt: null });
      mockTenantUpdate.mockResolvedValueOnce({
        id: 't1',
        name: 'Acme',
        slug: 'acme',
        config: {},
        deletedAt: new Date(),
      });
      mockRefreshTokenDeleteMany.mockResolvedValueOnce({ count: 0 });
      mockUserFindMany.mockResolvedValueOnce([{ email: 'a@acme.com', name: 'A' }]);
      mockSend.mockRejectedValueOnce(new Error('provider down'));

      await expect(service.softDelete('t1', 'u1')).resolves.toMatchObject({
        id: 't1',
      });
    });
  });

  describe('restore', () => {
    it('clears deletedAt on a soft-deleted tenant', async () => {
      mockTenantFindUnique.mockResolvedValueOnce({
        id: 't1',
        slug: 'acme',
        deletedAt: new Date(),
      });
      mockTenantUpdate.mockResolvedValueOnce({ id: 't1', deletedAt: null });
      mockApiKeyFindMany.mockResolvedValueOnce([]);

      await service.restore('t1');

      expect(mockTenantUpdate).toHaveBeenCalledWith({
        where: { id: 't1' },
        data: { deletedAt: null },
      });
    });

    it('rejects restore on a non-deleted tenant with 409', async () => {
      mockTenantFindUnique.mockResolvedValueOnce({ id: 't1', slug: 'acme', deletedAt: null });
      await expect(service.restore('t1')).rejects.toMatchObject({
        statusCode: 409,
        code: 'TENANT_NOT_DELETED',
      });
    });

    it('throws 404 when tenant not found', async () => {
      mockTenantFindUnique.mockResolvedValueOnce(null);
      await expect(service.restore('nope')).rejects.toMatchObject({
        statusCode: 404,
      });
    });

    it('allows restore even if deletedAt is older than 7 days (grace-period check belongs to purge job)', async () => {
      const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
      mockTenantFindUnique.mockResolvedValueOnce({
        id: 't1',
        slug: 'acme',
        deletedAt: eightDaysAgo,
      });
      mockTenantUpdate.mockResolvedValueOnce({ id: 't1', deletedAt: null });
      mockApiKeyFindMany.mockResolvedValueOnce([]);
      await expect(service.restore('t1')).resolves.toMatchObject({ id: 't1' });
    });
  });

  describe('getDeletionStatus', () => {
    it('returns null for active tenant', async () => {
      mockTenantFindUnique.mockResolvedValueOnce({ deletedAt: null });
      const result = await service.getDeletionStatus('t1');
      expect(result).toBeNull();
    });

    it('returns deletedAt + purgeAt for soft-deleted tenant', async () => {
      const deletedAt = new Date('2026-04-20T00:00:00Z');
      mockTenantFindUnique.mockResolvedValueOnce({ deletedAt });
      const result = await service.getDeletionStatus('t1');
      expect(result).toEqual({
        deletedAt,
        purgeAt: new Date(deletedAt.getTime() + 7 * 24 * 60 * 60 * 1000),
      });
    });
  });

  describe('hardDelete', () => {
    it('deletes the tenant row (cascades handled by Prisma schema)', async () => {
      mockTenantDelete.mockResolvedValueOnce({});
      await service.hardDelete('t1');
      expect(mockTenantDelete).toHaveBeenCalledWith({ where: { id: 't1' } });
    });
  });

  describe('getWidgetConfig', () => {
    it('should return tenant config', async () => {
      const config = { botName: 'Test Bot', colors: { primary: '#009688' } };
      mockTenantFindUnique.mockResolvedValue({ id: 'tenant-1', config });

      const result = await service.getWidgetConfig('tenant-1');

      expect(result).toEqual(config);
    });

    it('should throw 404 when tenant not found', async () => {
      mockTenantFindUnique.mockResolvedValue(null);

      await expect(service.getWidgetConfig('nonexistent')).rejects.toThrow('Tenant not found');
    });
  });

  describe('updateWidgetConfig', () => {
    it('should update tenant config', async () => {
      const newConfig = { botName: 'Updated Bot' };
      mockTenantUpdate.mockResolvedValue({ id: 'tenant-1', config: newConfig });

      const result = await service.updateWidgetConfig('tenant-1', newConfig);

      expect(mockTenantUpdate).toHaveBeenCalledWith({
        where: { id: 'tenant-1' },
        data: { config: newConfig },
      });
      expect(result.config).toEqual(newConfig);
    });
  });
});
