import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockTenantCreate = vi.fn();
const mockTenantFindUnique = vi.fn();
const mockTenantFindMany = vi.fn();
const mockTenantUpdate = vi.fn();
const mockTenantDelete = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    tenant: {
      create: mockTenantCreate,
      findUnique: mockTenantFindUnique,
      findMany: mockTenantFindMany,
      update: mockTenantUpdate,
      delete: mockTenantDelete,
    },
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
  });

  describe('delete', () => {
    it('should delete tenant', async () => {
      mockTenantFindUnique.mockResolvedValue({ id: 'tenant-1' });
      mockTenantDelete.mockResolvedValue({});

      await service.delete('tenant-1');

      expect(mockTenantDelete).toHaveBeenCalledWith({ where: { id: 'tenant-1' } });
    });

    it('should throw 404 when tenant not found', async () => {
      mockTenantFindUnique.mockResolvedValue(null);

      await expect(service.delete('nonexistent')).rejects.toThrow('Tenant not found');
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
