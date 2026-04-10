import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const { mockTenantFindUnique, mockTriggerProductSync, mockGetJobs } = vi.hoisted(() => ({
  mockTenantFindUnique: vi.fn(),
  mockTriggerProductSync: vi.fn(),
  mockGetJobs: vi.fn(),
}));

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    tenant: {
      findUnique: mockTenantFindUnique,
    },
  }),
}));

vi.mock('../sync.worker.js', () => ({
  triggerProductSync: mockTriggerProductSync,
}));

vi.mock('../../../lib/queue/index.js', () => ({
  QUEUE_NAMES: { PRODUCT_SYNC: 'product-sync' },
  getQueue: () => ({
    getJobs: mockGetJobs,
  }),
}));

import { IntegrationController } from '../integration.controller.js';

function createMockReq(): Partial<Request> {
  return {} as Partial<Request>;
}

function createMockRes(tenantId = 'tenant-1'): Partial<Response> {
  const res: Partial<Response> = {
    locals: { tenantId } as Record<string, unknown>,
    status: vi.fn().mockReturnThis() as unknown as Response['status'],
    json: vi.fn().mockReturnThis() as unknown as Response['json'],
  };
  return res;
}

describe('IntegrationController', () => {
  let controller: IntegrationController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new IntegrationController();
  });

  describe('triggerSync', () => {
    it('should return 200 with jobId on successful sync trigger', async () => {
      mockTenantFindUnique.mockResolvedValue({
        id: 'tenant-1',
        platform: 'WOOCOMMERCE',
        siteUrl: 'https://example.com',
        config: {
          woocommerce: {
            url: 'https://example.com',
            consumerKey: 'ck_test',
            consumerSecret: 'cs_test',
          },
        },
      });
      mockTriggerProductSync.mockResolvedValue('job-123');

      const req = createMockReq();
      const res = createMockRes();

      await controller.triggerSync(req as Request, res as Response);

      expect(mockTenantFindUnique).toHaveBeenCalledWith({
        where: { id: 'tenant-1' },
        select: { id: true, platform: true, siteUrl: true, config: true },
      });
      expect(mockTriggerProductSync).toHaveBeenCalledWith('tenant-1');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Product sync triggered',
        jobId: 'job-123',
        tenantId: 'tenant-1',
      });
    });

    it('should return 404 when tenant not found', async () => {
      mockTenantFindUnique.mockResolvedValue(null);

      const req = createMockReq();
      const res = createMockRes();

      await controller.triggerSync(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ error: 'Tenant not found' });
    });

    it('should return 400 when tenant is not WooCommerce', async () => {
      mockTenantFindUnique.mockResolvedValue({
        id: 'tenant-1',
        platform: 'CUSTOM',
        siteUrl: null,
        config: {},
      });

      const req = createMockReq();
      const res = createMockRes();

      await controller.triggerSync(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: 'Tenant is not a WooCommerce store' });
    });

    it('should return 400 when WooCommerce is not configured', async () => {
      mockTenantFindUnique.mockResolvedValue({
        id: 'tenant-1',
        platform: 'WOOCOMMERCE',
        siteUrl: 'https://example.com',
        config: {},
      });

      const req = createMockReq();
      const res = createMockRes();

      await controller.triggerSync(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: 'WooCommerce not configured for tenant' });
    });
  });

  describe('getJobs', () => {
    it('should return 200 with categorized jobs', async () => {
      const mockJob = {
        id: 'job-1',
        name: 'product-sync',
        data: { tenantId: 'tenant-1' },
        timestamp: Date.now(),
        finishedOn: undefined,
        failedReason: undefined,
      };

      mockGetJobs
        .mockResolvedValueOnce([mockJob])  // waiting
        .mockResolvedValueOnce([])         // active
        .mockResolvedValueOnce([])         // completed
        .mockResolvedValueOnce([]);        // failed

      const req = createMockReq();
      const res = createMockRes();

      await controller.getJobs(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        waiting: [expect.objectContaining({ id: 'job-1', name: 'product-sync' })],
        active: [],
        completed: [],
        failed: [],
      });
    });
  });
});
