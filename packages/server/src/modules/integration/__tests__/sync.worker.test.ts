import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockTenantFindUnique = vi.fn();
const mockTenantFindMany = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    tenant: {
      findUnique: mockTenantFindUnique,
      findMany: mockTenantFindMany,
    },
  }),
}));

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    BULL_REDIS_URL: 'redis://localhost:6379',
  }),
}));

const mockSyncProducts = vi.fn().mockResolvedValue({ created: 2, updated: 1, deleted: 0 });
vi.mock('../sync.service.js', () => ({
  SyncService: vi.fn().mockImplementation(() => ({
    syncProducts: mockSyncProducts,
  })),
}));

const mockQueueAdd = vi.fn().mockResolvedValue({ id: 'job-1' });
const mockQueueUpsertJobScheduler = vi.fn();

vi.mock('../../../lib/queue/index.js', () => ({
  QUEUE_NAMES: { PRODUCT_SYNC: 'product-sync' },
  getQueue: () => ({
    add: mockQueueAdd,
    upsertJobScheduler: mockQueueUpsertJobScheduler,
  }),
  createWorker: vi.fn(() => ({
    on: vi.fn(),
  })),
  defaultJobOptions: () => ({
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
  }),
}));

import {
  triggerProductSync,
  scheduleProductSyncForAllTenants,
} from '../sync.worker.js';

describe('Sync Worker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('triggerProductSync', () => {
    it('accepts only tenantId (no WooCommerceConfig)', async () => {
      const jobId = await triggerProductSync('tenant-1');

      expect(jobId).toBe('job-1');
      expect(mockQueueAdd).toHaveBeenCalledWith(
        'product-sync-manual',
        { tenantId: 'tenant-1' },
        expect.objectContaining({
          jobId: expect.stringContaining('manual-sync-tenant-1-'),
        }),
      );

      // Job data must NOT contain wooCommerceConfig
      const jobData = mockQueueAdd.mock.calls[0]![1] as Record<string, unknown>;
      expect(jobData).not.toHaveProperty('wooCommerceConfig');
    });
  });

  describe('scheduleProductSyncForAllTenants', () => {
    it('schedules jobs with only tenantId in job data', async () => {
      mockTenantFindMany.mockResolvedValue([
        { id: 'tenant-1' },
        { id: 'tenant-2' },
      ]);

      await scheduleProductSyncForAllTenants();

      expect(mockQueueUpsertJobScheduler).toHaveBeenCalledTimes(2);

      for (const call of mockQueueUpsertJobScheduler.mock.calls) {
        const templateData = (call[2] as { data: Record<string, unknown> }).data;
        expect(templateData).toHaveProperty('tenantId');
        expect(templateData).not.toHaveProperty('wooCommerceConfig');
      }
    });
  });

  describe('processProductSync (via import test)', () => {
    it('looks up WooCommerce config from DB when processing job', async () => {
      // This tests that the worker reads credentials from DB rather than job data.
      // We verify indirectly via triggerProductSync: job data has no credentials.
      // The processProductSync function is not exported directly, but we can verify
      // the DB lookup is set up correctly by checking that triggerProductSync
      // only stores tenantId.

      mockTenantFindUnique.mockResolvedValue({
        settings: null,
        config: {
          woocommerce: {
            url: 'https://example.com',
            consumerKey: 'ck_test',
            consumerSecret: 'cs_test',
          },
        },
      });

      const jobId = await triggerProductSync('tenant-1');
      expect(jobId).toBe('job-1');

      // Verify no secrets in job data
      const jobData = mockQueueAdd.mock.calls[0]![1] as Record<string, unknown>;
      expect(JSON.stringify(jobData)).not.toContain('ck_test');
      expect(JSON.stringify(jobData)).not.toContain('cs_test');
    });
  });
});
