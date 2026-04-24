import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const mockCreate = vi.fn();
const mockGetById = vi.fn();
const mockUpdate = vi.fn();
const mockSoftDelete = vi.fn();
const mockRestore = vi.fn();
const mockGetDeletionStatus = vi.fn();

vi.mock('../tenant.service.js', () => ({
  TenantService: vi.fn().mockImplementation(() => ({
    create: mockCreate,
    getById: mockGetById,
    update: mockUpdate,
    softDelete: mockSoftDelete,
    restore: mockRestore,
    getDeletionStatus: mockGetDeletionStatus,
  })),
}));

import { TenantController } from '../tenant.controller.js';
import { TenantService } from '../tenant.service.js';

function createMockReq(
  overrides: { params?: Record<string, string>; body?: Record<string, unknown>; user?: { userId: string; tenantId: string; role: string } } = {},
): Partial<Request> {
  return {
    params: overrides.params ?? {},
    body: overrides.body ?? {},
    user: overrides.user ?? { userId: 'user-1', tenantId: 'tenant-1', role: 'owner' },
  } as Partial<Request>;
}

function createMockRes(): Partial<Response> {
  const res: Partial<Response> = {
    status: vi.fn().mockReturnThis() as unknown as Response['status'],
    json: vi.fn().mockReturnThis() as unknown as Response['json'],
    send: vi.fn().mockReturnThis() as unknown as Response['send'],
  };
  return res;
}

describe('TenantController', () => {
  let controller: TenantController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new TenantController(new TenantService() as unknown as InstanceType<typeof TenantService>);
  });

  describe('create', () => {
    it('should return 201 with created tenant', async () => {
      const tenant = { id: 'tenant-1', name: 'Test', slug: 'test' };
      mockCreate.mockResolvedValue(tenant);

      const req = createMockReq({ body: { name: 'Test', slug: 'test' } });
      const res = createMockRes();

      await controller.create(req as Request, res as Response);

      expect(mockCreate).toHaveBeenCalledWith({ name: 'Test', slug: 'test' });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith(tenant);
    });

    it('should throw ZodError on invalid slug', async () => {
      const req = createMockReq({ body: { name: 'Test', slug: 'INVALID SLUG!' } });
      const res = createMockRes();

      await expect(controller.create(req as Request, res as Response)).rejects.toThrow();
    });

    it('should throw ZodError when name is empty', async () => {
      const req = createMockReq({ body: { name: '', slug: 'test' } });
      const res = createMockRes();

      await expect(controller.create(req as Request, res as Response)).rejects.toThrow();
    });
  });

  describe('getById', () => {
    it('should return 200 with tenant when id matches auth tenant', async () => {
      const tenant = { id: 'tenant-1', name: 'Test' };
      mockGetById.mockResolvedValue(tenant);

      const req = createMockReq({ params: { id: 'tenant-1' } });
      const res = createMockRes();

      await controller.getById(req as Request, res as Response);

      expect(mockGetById).toHaveBeenCalledWith('tenant-1');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(tenant);
    });

    it('should return 403 when id does not match auth tenant', async () => {
      const req = createMockReq({ params: { id: 'other-tenant' } });
      const res = createMockRes();

      await controller.getById(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({ error: 'Access denied' });
      expect(mockGetById).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it('should return 200 with array containing the auth user tenant', async () => {
      const tenant = { id: 'tenant-1', name: 'Test' };
      mockGetById.mockResolvedValue(tenant);

      const req = createMockReq();
      const res = createMockRes();

      await controller.list(req as Request, res as Response);

      expect(mockGetById).toHaveBeenCalledWith('tenant-1');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith([tenant]);
    });

    it('should return 200 with empty array when tenant not found', async () => {
      mockGetById.mockResolvedValue(null);

      const req = createMockReq();
      const res = createMockRes();

      await controller.list(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith([]);
    });
  });

  describe('update', () => {
    it('should return 200 with updated tenant when id matches', async () => {
      const updated = { id: 'tenant-1', name: 'Updated' };
      mockUpdate.mockResolvedValue(updated);

      const req = createMockReq({
        params: { id: 'tenant-1' },
        body: { name: 'Updated' },
      });
      const res = createMockRes();

      await controller.update(req as Request, res as Response);

      expect(mockUpdate).toHaveBeenCalledWith('tenant-1', { name: 'Updated' });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(updated);
    });

    it('should return 403 when id does not match auth tenant', async () => {
      const req = createMockReq({
        params: { id: 'other-tenant' },
        body: { name: 'Updated' },
      });
      const res = createMockRes();

      await controller.update(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it('member role can update config.webhookUrl', async () => {
      const updated = { id: 'tenant-1', config: { webhookUrl: 'https://hooks.example.com' } };
      mockUpdate.mockResolvedValue(updated);

      const req = createMockReq({
        params: { id: 'tenant-1' },
        body: { config: { webhookUrl: 'https://hooks.example.com' } },
        user: { userId: 'user-1', tenantId: 'tenant-1', role: 'member' },
      });
      const res = createMockRes();

      await controller.update(req as Request, res as Response);

      expect(mockUpdate).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('member role can update config.integrations', async () => {
      const updated = {
        id: 'tenant-1',
        config: { integrations: { webhookSourceName: 'acme' } },
      };
      mockUpdate.mockResolvedValue(updated);

      const req = createMockReq({
        params: { id: 'tenant-1' },
        body: { config: { integrations: { webhookSourceName: 'acme' } } },
        user: { userId: 'user-1', tenantId: 'tenant-1', role: 'member' },
      });
      const res = createMockRes();

      await controller.update(req as Request, res as Response);

      expect(mockUpdate).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('member role is blocked from changing workspace name', async () => {
      const req = createMockReq({
        params: { id: 'tenant-1' },
        body: { name: 'Updated Name' },
        user: { userId: 'user-1', tenantId: 'tenant-1', role: 'member' },
      });
      const res = createMockRes();

      await controller.update(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it('member role is blocked from changing domain', async () => {
      const req = createMockReq({
        params: { id: 'tenant-1' },
        body: { domain: 'new.example.com' },
        user: { userId: 'user-1', tenantId: 'tenant-1', role: 'member' },
      });
      const res = createMockRes();

      await controller.update(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it('member role is blocked from changing config.woocommerce', async () => {
      const req = createMockReq({
        params: { id: 'tenant-1' },
        body: {
          config: {
            woocommerce: { url: 'https://x.com', consumerKey: 'aaaaaaaaaa', consumerSecret: 'bbbbbbbbbb' },
          },
        },
        user: { userId: 'user-1', tenantId: 'tenant-1', role: 'member' },
      });
      const res = createMockRes();

      await controller.update(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it('member role is blocked from changing config.timezone', async () => {
      const req = createMockReq({
        params: { id: 'tenant-1' },
        body: { config: { timezone: 'Asia/Kolkata' } },
        user: { userId: 'user-1', tenantId: 'tenant-1', role: 'member' },
      });
      const res = createMockRes();

      await controller.update(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it('admin role can update any field (workspace name + woocommerce credentials)', async () => {
      const updated = { id: 'tenant-1', name: 'Updated' };
      mockUpdate.mockResolvedValue(updated);

      const req = createMockReq({
        params: { id: 'tenant-1' },
        body: {
          name: 'Updated',
          config: {
            woocommerce: { url: 'https://x.com', consumerKey: 'aaaaaaaaaa', consumerSecret: 'bbbbbbbbbb' },
          },
        },
        user: { userId: 'user-1', tenantId: 'tenant-1', role: 'admin' },
      });
      const res = createMockRes();

      await controller.update(req as Request, res as Response);

      expect(mockUpdate).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });
  });

  describe('delete (soft-delete)', () => {
    it('returns 200 with deletedAt + purgeAt when owner matches tenant', async () => {
      const deletedAt = new Date('2026-04-21T00:00:00Z');
      const purgeAt = new Date('2026-04-28T00:00:00Z');
      mockSoftDelete.mockResolvedValue({ id: 'tenant-1', deletedAt, purgeAt });

      const req = createMockReq({ params: { id: 'tenant-1' } });
      const res = createMockRes();

      await controller.delete(req as Request, res as Response);

      expect(mockSoftDelete).toHaveBeenCalledWith('tenant-1', 'user-1');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        id: 'tenant-1',
        deletedAt: deletedAt.toISOString(),
        purgeAt: purgeAt.toISOString(),
      });
    });

    it('returns 403 when id does not match auth tenant', async () => {
      const req = createMockReq({ params: { id: 'other-tenant' } });
      const res = createMockRes();

      await controller.delete(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockSoftDelete).not.toHaveBeenCalled();
    });

    it('returns 403 when caller is not owner', async () => {
      const req = createMockReq({
        params: { id: 'tenant-1' },
        user: { userId: 'user-1', tenantId: 'tenant-1', role: 'admin' },
      });
      const res = createMockRes();

      await controller.delete(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockSoftDelete).not.toHaveBeenCalled();
    });
  });

  describe('restore', () => {
    it('calls service.restore and returns 200 for owner', async () => {
      mockRestore.mockResolvedValue({ id: 'tenant-1' });
      const req = createMockReq({ params: { id: 'tenant-1' } });
      const res = createMockRes();
      await controller.restore(req as Request, res as Response);
      expect(mockRestore).toHaveBeenCalledWith('tenant-1');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ id: 'tenant-1', deletedAt: null });
    });

    it('returns 403 for non-owner', async () => {
      const req = createMockReq({
        params: { id: 'tenant-1' },
        user: { userId: 'user-1', tenantId: 'tenant-1', role: 'admin' },
      });
      const res = createMockRes();
      await controller.restore(req as Request, res as Response);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockRestore).not.toHaveBeenCalled();
    });
  });

  describe('deletionStatus', () => {
    it('returns null/null for active tenant', async () => {
      mockGetDeletionStatus.mockResolvedValue(null);
      const req = createMockReq({ params: { id: 'tenant-1' } });
      const res = createMockRes();
      await controller.deletionStatus(req as Request, res as Response);
      expect(res.json).toHaveBeenCalledWith({ deletedAt: null, purgeAt: null });
    });

    it('returns deletedAt + purgeAt for soft-deleted tenant', async () => {
      const deletedAt = new Date('2026-04-21T00:00:00Z');
      const purgeAt = new Date('2026-04-28T00:00:00Z');
      mockGetDeletionStatus.mockResolvedValue({ deletedAt, purgeAt });
      const req = createMockReq({ params: { id: 'tenant-1' } });
      const res = createMockRes();
      await controller.deletionStatus(req as Request, res as Response);
      expect(res.json).toHaveBeenCalledWith({
        deletedAt: deletedAt.toISOString(),
        purgeAt: purgeAt.toISOString(),
      });
    });
  });
});
