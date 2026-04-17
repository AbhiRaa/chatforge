import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('pino', () => {
  const factory = () => ({
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  });
  return { default: factory, pino: factory };
});

const mockLeadCount = vi.fn();
const mockLeadFindMany = vi.fn();
const mockTenantFindUnique = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    lead: {
      count: mockLeadCount,
      findMany: mockLeadFindMany,
    },
    tenant: {
      findUnique: mockTenantFindUnique,
    },
  }),
}));

const queueStub = {
  getJobCounts: vi.fn(),
  getJobSchedulers: vi.fn(),
  getJobs: vi.fn(),
  isPaused: vi.fn(),
};

const mockGetQueue = vi.fn(() => queueStub);

vi.mock('../../../lib/queue/index.js', () => ({
  QUEUE_NAMES: {
    PRODUCT_SYNC: 'product-sync',
    CONTENT_SYNC: 'content-sync',
    ANALYTICS_AGGREGATION: 'analytics-aggregation',
    USAGE_FLUSH: 'usage-flush',
    WEBHOOK: 'webhook',
    LEAD_DECAY: 'lead-decay',
  },
  getQueue: (...args: unknown[]) => mockGetQueue(...(args as [])),
  defaultJobOptions: () => ({}),
}));

const mockTriggerProductSync = vi.fn();
const mockTriggerContentSync = vi.fn();
const mockTriggerAnalyticsAggregation = vi.fn();
const mockTriggerUsageFlush = vi.fn();
const mockTriggerLeadDecay = vi.fn();

vi.mock('../../integration/sync.worker.js', () => ({
  triggerProductSync: (...args: unknown[]) => mockTriggerProductSync(...args),
}));
vi.mock('../../integration/content-sync.worker.js', () => ({
  triggerContentSync: (...args: unknown[]) => mockTriggerContentSync(...args),
}));
vi.mock('../../analytics/analytics.worker.js', () => ({
  triggerAnalyticsAggregation: (...args: unknown[]) =>
    mockTriggerAnalyticsAggregation(...args),
}));
vi.mock('../../usage/usage.worker.js', () => ({
  triggerUsageFlush: (...args: unknown[]) => mockTriggerUsageFlush(...args),
}));
vi.mock('../../lead/lead-decay.worker.js', () => ({
  triggerLeadDecay: (...args: unknown[]) => mockTriggerLeadDecay(...args),
}));

const mockRetryLeadWebhook = vi.fn();
vi.mock('../../admin/admin.service.js', () => ({
  AdminService: vi.fn().mockImplementation(() => ({
    retryLeadWebhook: mockRetryLeadWebhook,
  })),
}));

import { AppError } from '../../../lib/errors.js';
import { SchedulersService, SCHEDULERS } from '../schedulers.service.js';

describe('SchedulersService', () => {
  let service: SchedulersService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new SchedulersService();

    queueStub.getJobCounts.mockResolvedValue({
      waiting: 0,
      active: 0,
      delayed: 0,
      failed: 0,
      completed: 0,
    });
    queueStub.getJobSchedulers.mockResolvedValue([]);
    queueStub.getJobs.mockResolvedValue([]);
    queueStub.isPaused.mockResolvedValue(false);
    mockLeadCount.mockResolvedValue(0);
    mockLeadFindMany.mockResolvedValue([]);
    mockTenantFindUnique.mockResolvedValue({
      platform: 'WOOCOMMERCE',
      config: { woocommerce: { consumerKey: 'ck_test' } },
    });

    mockTriggerProductSync.mockResolvedValue('job-product');
    mockTriggerContentSync.mockResolvedValue('job-content');
    mockTriggerAnalyticsAggregation.mockResolvedValue('job-analytics');
    mockTriggerUsageFlush.mockResolvedValue('job-usage');
    mockTriggerLeadDecay.mockResolvedValue('job-decay');
  });

  describe('registry', () => {
    it('exposes six schedulers with label and description', () => {
      expect(SCHEDULERS).toHaveLength(6);
      for (const s of SCHEDULERS) {
        expect(s.label.length).toBeGreaterThan(0);
        expect(s.description.length).toBeGreaterThan(20);
      }
      expect(SCHEDULERS.find((s) => s.id === 'webhook')?.canRunNow).toBe(false);
    });

    it('flags product-sync and content-sync as WooCommerce-dependent', () => {
      expect(SCHEDULERS.find((s) => s.id === 'product-sync')?.requiresIntegration).toBe(
        'WOOCOMMERCE',
      );
      expect(SCHEDULERS.find((s) => s.id === 'content-sync')?.requiresIntegration).toBe(
        'WOOCOMMERCE',
      );
      expect(
        SCHEDULERS.find((s) => s.id === 'analytics-aggregation')?.requiresIntegration,
      ).toBeNull();
    });
  });

  describe('list', () => {
    it('returns all schedulers with counts + summary', async () => {
      queueStub.getJobCounts.mockResolvedValue({
        waiting: 2,
        active: 1,
        delayed: 0,
        failed: 3,
        completed: 10,
      });
      mockLeadCount.mockResolvedValue(4);

      const result = await service.list('tenant-1');

      expect(result.schedulers).toHaveLength(6);
      expect(result.summary).toEqual({
        totalWaiting: 2 * 6,
        totalActive: 1 * 6,
        totalFailed: 3 * 6,
        deadLetters: 4,
      });
      expect(mockLeadCount).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', webhookStatus: 'dead' },
      });
    });

    it('reports last run as success when completed is newer than failed', async () => {
      const now = Date.now();
      queueStub.getJobs.mockImplementation((states: string[]) => {
        if (states.includes('completed')) {
          return Promise.resolve([{ finishedOn: now, failedReason: null }]);
        }
        if (states.includes('failed')) {
          return Promise.resolve([{ finishedOn: now - 60_000, failedReason: 'boom' }]);
        }
        return Promise.resolve([]);
      });

      const result = await service.list('tenant-1');
      const first = result.schedulers[0]!;
      expect(first.lastRunStatus).toBe('success');
      expect(first.lastError).toBeNull();
      expect(first.lastRunAt).toBe(new Date(now).toISOString());
    });

    it('reports last run as failed and surfaces failedReason when failure is newer', async () => {
      const now = Date.now();
      queueStub.getJobs.mockImplementation((states: string[]) => {
        if (states.includes('completed')) {
          return Promise.resolve([{ finishedOn: now - 60_000 }]);
        }
        if (states.includes('failed')) {
          return Promise.resolve([{ finishedOn: now, failedReason: 'db timeout' }]);
        }
        return Promise.resolve([]);
      });

      const result = await service.list('tenant-1');
      const first = result.schedulers[0]!;
      expect(first.lastRunStatus).toBe('failed');
      expect(first.lastError).toBe('db timeout');
    });

    it('marks WC-backed schedulers as integrationConnected=false when no tenant config', async () => {
      mockTenantFindUnique.mockResolvedValue({ platform: 'SHOPIFY', config: {} });
      const result = await service.list('tenant-1');
      const product = result.schedulers.find((s) => s.id === 'product-sync');
      const content = result.schedulers.find((s) => s.id === 'content-sync');
      const analytics = result.schedulers.find((s) => s.id === 'analytics-aggregation');
      expect(product?.requiresIntegration).toBe('WOOCOMMERCE');
      expect(product?.integrationConnected).toBe(false);
      expect(content?.integrationConnected).toBe(false);
      // Non-integration schedulers are always "connected".
      expect(analytics?.requiresIntegration).toBeNull();
      expect(analytics?.integrationConnected).toBe(true);
    });

    it('marks WC-backed schedulers as integrationConnected=true when config present', async () => {
      const result = await service.list('tenant-1');
      const product = result.schedulers.find((s) => s.id === 'product-sync');
      expect(product?.integrationConnected).toBe(true);
    });

    it('surfaces nextRunAt from getJobSchedulers', async () => {
      const next = Date.now() + 600_000;
      queueStub.getJobSchedulers.mockResolvedValue([{ next, pattern: '0 */6 * * *' }]);

      const result = await service.list('tenant-1');
      const productSync = result.schedulers.find((s) => s.id === 'product-sync');
      expect(productSync?.nextRunAt).toBe(new Date(next).toISOString());
    });
  });

  describe('runNow', () => {
    it('routes product-sync to triggerProductSync with tenantId', async () => {
      const res = await service.runNow('product-sync', 'tenant-1');
      expect(mockTriggerProductSync).toHaveBeenCalledWith('tenant-1');
      expect(res).toEqual({ jobId: 'job-product' });
    });

    it('routes analytics-aggregation with yesterday date', async () => {
      await service.runNow('analytics-aggregation', 'tenant-1');
      expect(mockTriggerAnalyticsAggregation).toHaveBeenCalledTimes(1);
      const [tenantId, date] = mockTriggerAnalyticsAggregation.mock.calls[0] ?? [];
      expect(tenantId).toBe('tenant-1');
      expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('routes usage-flush and lead-decay (global jobs)', async () => {
      const u = await service.runNow('usage-flush', 'tenant-1');
      expect(mockTriggerUsageFlush).toHaveBeenCalled();
      expect(u.jobId).toBe('job-usage');

      const d = await service.runNow('lead-decay', 'tenant-1');
      expect(mockTriggerLeadDecay).toHaveBeenCalled();
      expect(d.jobId).toBe('job-decay');
    });

    it('rejects product-sync when tenant is not WooCommerce', async () => {
      mockTenantFindUnique.mockResolvedValue({
        platform: 'SHOPIFY',
        config: {},
      });
      await expect(service.runNow('product-sync', 'tenant-1')).rejects.toMatchObject({
        statusCode: 400,
        code: 'SCHEDULER_NOT_CONNECTED',
      });
      expect(mockTriggerProductSync).not.toHaveBeenCalled();
    });

    it('rejects content-sync when WooCommerce consumerKey missing', async () => {
      mockTenantFindUnique.mockResolvedValue({
        platform: 'WOOCOMMERCE',
        config: { woocommerce: {} },
      });
      await expect(service.runNow('content-sync', 'tenant-1')).rejects.toMatchObject({
        statusCode: 400,
        code: 'SCHEDULER_NOT_CONNECTED',
      });
      expect(mockTriggerContentSync).not.toHaveBeenCalled();
    });

    it('does not gate non-integration schedulers on WooCommerce', async () => {
      mockTenantFindUnique.mockResolvedValue({ platform: 'SHOPIFY', config: {} });
      const res = await service.runNow('analytics-aggregation', 'tenant-1');
      expect(mockTriggerAnalyticsAggregation).toHaveBeenCalled();
      expect(res.jobId).toBe('job-analytics');
    });

    it('rejects the event-driven webhook queue', async () => {
      await expect(service.runNow('webhook', 'tenant-1')).rejects.toBeInstanceOf(AppError);
      await expect(service.runNow('webhook', 'tenant-1')).rejects.toMatchObject({
        statusCode: 400,
        code: 'SCHEDULER_NOT_RUNNABLE',
      });
    });

    it('rejects unknown scheduler id with 404', async () => {
      await expect(service.runNow('nope', 'tenant-1')).rejects.toMatchObject({
        statusCode: 404,
        code: 'SCHEDULER_NOT_FOUND',
      });
    });
  });

  describe('retryFailed', () => {
    it('calls retry() on up to 100 failed jobs and skips races', async () => {
      const retry = vi.fn().mockResolvedValue(undefined);
      const retryThrows = vi.fn().mockRejectedValue(new Error('gone'));
      queueStub.getJobs.mockResolvedValue([{ retry }, { retry }, { retry: retryThrows }]);

      const result = await service.retryFailed('product-sync');

      expect(queueStub.getJobs).toHaveBeenCalledWith(['failed'], 0, 99);
      expect(retry).toHaveBeenCalledTimes(2);
      expect(retryThrows).toHaveBeenCalledTimes(1);
      expect(result.retried).toBe(2);
    });
  });

  describe('dead letters', () => {
    it('lists dead webhook leads scoped to the tenant', async () => {
      const now = new Date();
      mockLeadFindMany.mockResolvedValue([
        {
          id: 'lead-1',
          name: 'Alice',
          email: 'a@x.com',
          phone: null,
          organization: null,
          webhookRetryCount: 5,
          webhookLastError: '500 Internal',
          webhookLastAttemptAt: now,
          createdAt: now,
        },
      ]);

      const items = await service.listDeadLetters('tenant-1');

      expect(mockLeadFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tenantId: 'tenant-1', webhookStatus: 'dead' },
          take: 50,
        }),
      );
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        id: 'lead-1',
        retryCount: 5,
        lastError: '500 Internal',
      });
    });

    it('delegates replay to AdminService.retryLeadWebhook', async () => {
      mockRetryLeadWebhook.mockResolvedValue({});
      await service.replayDeadLetter('tenant-1', 'lead-1', 'user-1');
      expect(mockRetryLeadWebhook).toHaveBeenCalledWith('tenant-1', 'lead-1', 'user-1');
    });
  });
});
