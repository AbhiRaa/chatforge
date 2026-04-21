import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiKeyService } from '../api-key.service.js';

const mockDb = {
  apiKey: {
    create: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  tenant: {
    findUnique: vi.fn(),
  },
};

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => mockDb,
}));

describe('ApiKeyService', () => {
  let service: ApiKeyService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new ApiKeyService();
  });

  describe('create', () => {
    it('should generate a publishable key with pk_ prefix', async () => {
      mockDb.apiKey.create.mockResolvedValue({
        id: 'key-1',
        tenantId: 'tenant-1',
        type: 'publishable',
        keyPrefix: 'pk_abcdef',
        keyHash: 'hash123',
        label: null,
        lastUsedAt: null,
        revokedAt: null,
        createdAt: new Date(),
      });

      const result = await service.create({
        tenantId: 'tenant-1',
        type: 'publishable',
      });

      expect(result.plaintext).toMatch(/^pk_[a-f0-9]{64}$/);
      expect(result.key.type).toBe('publishable');
      expect(result.key.keyPrefix).toMatch(/^pk_/);
      expect(mockDb.apiKey.create).toHaveBeenCalledOnce();

      const createCall = mockDb.apiKey.create.mock.calls[0]![0];
      expect(createCall.data.keyHash).toBeDefined();
      expect(createCall.data.keyHash).not.toBe(result.plaintext);
    });

    it('should generate a secret key with sk_ prefix', async () => {
      mockDb.apiKey.create.mockResolvedValue({
        id: 'key-2',
        tenantId: 'tenant-1',
        type: 'secret',
        keyPrefix: 'sk_abcdef',
        keyHash: 'hash456',
        label: null,
        lastUsedAt: null,
        revokedAt: null,
        createdAt: new Date(),
      });

      const result = await service.create({
        tenantId: 'tenant-1',
        type: 'secret',
      });

      expect(result.plaintext).toMatch(/^sk_[a-f0-9]{64}$/);
      expect(result.key.type).toBe('secret');
    });

    it('should store SHA-256 hash, not plaintext', async () => {
      mockDb.apiKey.create.mockImplementation(({ data }: { data: Record<string, unknown> }) => ({
        ...data,
        id: 'key-1',
        lastUsedAt: null,
        revokedAt: null,
        createdAt: new Date(),
      }));

      const result = await service.create({
        tenantId: 'tenant-1',
        type: 'publishable',
      });

      const createCall = mockDb.apiKey.create.mock.calls[0]![0];
      const storedHash = createCall.data.keyHash as string;
      expect(storedHash).not.toBe(result.plaintext);
      expect(storedHash).toMatch(/^[a-f0-9]{64}$/);
    });

    it('should include label when provided', async () => {
      mockDb.apiKey.create.mockResolvedValue({
        id: 'key-1',
        tenantId: 'tenant-1',
        type: 'publishable',
        keyPrefix: 'pk_abc',
        keyHash: 'hash',
        label: 'Production Widget',
        lastUsedAt: null,
        revokedAt: null,
        createdAt: new Date(),
      });

      await service.create({
        tenantId: 'tenant-1',
        type: 'publishable',
        label: 'Production Widget',
      });

      const createCall = mockDb.apiKey.create.mock.calls[0]![0];
      expect(createCall.data.label).toBe('Production Widget');
    });
  });

  describe('listByTenant', () => {
    it('returns non-revoked keys normalized to the public record shape', async () => {
      const keys = [
        {
          id: 'key-1',
          tenantId: 'tenant-1',
          type: 'publishable',
          keyPrefix: 'pk_abc123',
          keyHash: 'sha256-goes-here',
          label: null,
          allowedOrigins: ['https://acme.com'],
          expiresAt: null,
          lastUsedAt: null,
          revokedAt: null,
          createdAt: new Date(),
        },
      ];
      mockDb.apiKey.findMany.mockResolvedValue(keys);

      const result = await service.listByTenant('tenant-1');

      expect(result).toHaveLength(1);
      expect(result[0]!).toMatchObject({
        keyPrefix: 'pk_abc123',
        allowedOrigins: ['https://acme.com'],
        expiresAt: null,
      });
      // Hash is stripped by the normalizer even though the DB row carries it.
      expect((result[0] as unknown as { keyHash?: string }).keyHash).toBeUndefined();
      expect(mockDb.apiKey.findMany).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', revokedAt: null },
        orderBy: { createdAt: 'desc' },
      });
    });
  });

  describe('revoke', () => {
    it('should set revokedAt on the key', async () => {
      mockDb.apiKey.findFirst.mockResolvedValue({
        id: 'key-1',
        tenantId: 'tenant-1',
        revokedAt: null,
      });
      mockDb.apiKey.update.mockResolvedValue({});

      await service.revoke('tenant-1', 'key-1');

      expect(mockDb.apiKey.update).toHaveBeenCalledWith({
        where: { id: 'key-1' },
        data: { revokedAt: expect.any(Date) },
      });
    });

    it('should throw if key not found or belongs to different tenant', async () => {
      mockDb.apiKey.findFirst.mockResolvedValue(null);

      await expect(service.revoke('tenant-1', 'key-999')).rejects.toThrow('API key not found');
    });
  });

  describe('rotate', () => {
    it('should revoke old key and create new one of same type', async () => {
      const oldKey = {
        id: 'key-1',
        tenantId: 'tenant-1',
        type: 'publishable',
        keyPrefix: 'pk_old',
        keyHash: 'old-hash',
        label: 'Widget Key',
        revokedAt: null,
        createdAt: new Date(),
      };
      mockDb.apiKey.findFirst.mockResolvedValue(oldKey);
      mockDb.apiKey.update.mockResolvedValue({});
      mockDb.apiKey.create.mockImplementation(({ data }: { data: Record<string, unknown> }) => ({
        ...data,
        id: 'key-2',
        lastUsedAt: null,
        revokedAt: null,
        createdAt: new Date(),
      }));

      const result = await service.rotate('tenant-1', 'key-1');

      expect(mockDb.apiKey.update).toHaveBeenCalledWith({
        where: { id: 'key-1' },
        data: { revokedAt: expect.any(Date) },
      });
      expect(result.plaintext).toMatch(/^pk_/);
      expect(result.key.type).toBe('publishable');
    });
  });

  describe('updateLabel', () => {
    it('should rename a key without rotating', async () => {
      mockDb.apiKey.findFirst.mockResolvedValue({
        id: 'key-1',
        tenantId: 'tenant-1',
        type: 'publishable',
        keyPrefix: 'pk_abc',
        keyHash: 'hash-stays',
        label: 'Old',
        lastUsedAt: null,
        revokedAt: null,
        createdAt: new Date(),
      });
      mockDb.apiKey.update.mockResolvedValue({
        id: 'key-1',
        tenantId: 'tenant-1',
        type: 'publishable',
        keyPrefix: 'pk_abc',
        label: 'New',
        lastUsedAt: null,
        createdAt: new Date(),
      });

      const result = await service.updateLabel('tenant-1', 'key-1', 'New');

      expect(result.label).toBe('New');
      expect(mockDb.apiKey.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'key-1' },
          data: { label: 'New' },
        }),
      );
      const updateCall = mockDb.apiKey.update.mock.calls[0]![0] as { data: Record<string, unknown> };
      expect(updateCall.data).not.toHaveProperty('keyHash');
    });

    it('should normalize empty string label to null', async () => {
      mockDb.apiKey.findFirst.mockResolvedValue({
        id: 'key-1',
        tenantId: 'tenant-1',
        revokedAt: null,
      });
      mockDb.apiKey.update.mockResolvedValue({
        id: 'key-1',
        tenantId: 'tenant-1',
        type: 'publishable',
        keyPrefix: 'pk_abc',
        label: null,
        lastUsedAt: null,
        createdAt: new Date(),
      });

      await service.updateLabel('tenant-1', 'key-1', '');

      expect(mockDb.apiKey.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { label: null } }),
      );
    });

    it('should throw 404 when key not found or cross-tenant', async () => {
      mockDb.apiKey.findFirst.mockResolvedValue(null);

      await expect(
        service.updateLabel('tenant-1', 'key-999', 'Anything'),
      ).rejects.toThrow('API key not found');
      expect(mockDb.apiKey.update).not.toHaveBeenCalled();
    });
  });

  describe('resolveByHash', () => {
    it('should return tenant info for active key', async () => {
      mockDb.apiKey.findUnique.mockResolvedValue({
        id: 'key-1',
        tenantId: 'tenant-1',
        type: 'publishable',
        revokedAt: null,
        tenant: {
          id: 'tenant-1',
          name: 'Test Tenant',
          slug: 'test',
        },
      });
      mockDb.apiKey.update.mockResolvedValue({});

      const result = await service.resolveByHash('somehash');

      expect(result).not.toBeNull();
      expect(result!.tenantId).toBe('tenant-1');
      expect(result!.type).toBe('publishable');
    });

    it('should return null for revoked key', async () => {
      mockDb.apiKey.findUnique.mockResolvedValue({
        id: 'key-1',
        tenantId: 'tenant-1',
        type: 'publishable',
        revokedAt: new Date(),
      });

      const result = await service.resolveByHash('somehash');

      expect(result).toBeNull();
    });

    it('should return null for non-existent key', async () => {
      mockDb.apiKey.findUnique.mockResolvedValue(null);

      const result = await service.resolveByHash('nonexistent');

      expect(result).toBeNull();
    });
  });
});
