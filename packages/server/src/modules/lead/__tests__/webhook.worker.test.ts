import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Job } from 'bullmq';
import { register } from 'prom-client';

const mockLeadUpdate = vi.fn();
const mockLeadFindUnique = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    lead: {
      update: mockLeadUpdate,
      findUnique: mockLeadFindUnique,
    },
  }),
}));

vi.mock('../../../lib/url-guard.js', () => ({
  validateOutboundUrl: vi.fn().mockResolvedValue(undefined),
}));

const mockQueueAdd = vi.fn().mockResolvedValue({ id: 'job-1' });

const workerListeners: Record<string, (...args: unknown[]) => void> = {};
const mockWorker = {
  on: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
    workerListeners[event] = fn;
  }),
};

vi.mock('../../../lib/queue/index.js', () => ({
  QUEUE_NAMES: { WEBHOOK: 'webhook' },
  getQueue: () => ({ add: mockQueueAdd }),
  createWorker: vi.fn().mockImplementation(() => mockWorker),
}));

import {
  processWebhookDelivery,
  enqueueWebhook,
  startWebhookWorker,
  setOnDeadHook,
  type WebhookJobData,
} from '../webhook.worker.js';
import { leadWebhookDeliveryDuration } from '../../../middleware/metrics.js';

function createMockJob(data: WebhookJobData, attemptsMade: number = 0): Job<WebhookJobData> {
  return {
    id: 'test-job-1',
    data,
    attemptsMade,
  } as unknown as Job<WebhookJobData>;
}

const sampleData: WebhookJobData = {
  leadId: 'lead-1',
  webhookUrl: 'https://hooks.example.com/leads',
  lead: {
    id: 'lead-1',
    email: 'user@test.com',
    name: 'John',
    phone: '+1234567890',
    interestedProduct: 'Widget Pro',
    score: 55,
    scoreBreakdown: { subtotal: 55, final: 55 },
  },
};

describe('webhook.worker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    register.resetMetrics();
    for (const key of Object.keys(workerListeners)) delete workerListeners[key];
    // Default: tenant exists, no webhook source configured. Individual tests
    // override this to exercise the source-resolution path.
    mockLeadFindUnique.mockResolvedValue({
      tenantId: 'tenant-1',
      tenant: { config: {} },
    });
  });

  describe('processWebhookDelivery', () => {
    it('delivers webhook and marks lead delivered on success', async () => {
      const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      global.fetch = mockFetch;
      mockLeadUpdate.mockResolvedValue({});

      const job = createMockJob({ ...sampleData, enqueuedAt: Date.now() - 250 });
      await processWebhookDelivery(job);

      // Metric: observation with outcome=delivered is present for tenant-1.
      const histo = await leadWebhookDeliveryDuration.get();
      const delivered = histo.values.find(
        (v) =>
          v.labels['outcome'] === 'delivered' &&
          v.labels['tenant_id'] === 'tenant-1' &&
          v.metricName === 'lead_webhook_delivery_duration_seconds_count',
      );
      expect(delivered?.value).toBe(1);

      // Fetch payload includes score + scoreBreakdown + Idempotency-Key header.
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const firstCall = mockFetch.mock.calls[0]!;
      const url = firstCall[0] as string;
      const init = firstCall[1] as RequestInit;
      expect(url).toBe('https://hooks.example.com/leads');
      expect(init.method).toBe('POST');
      expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
      expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe('lead-lead-1-0');
      const body = JSON.parse(init.body as string);
      expect(body.lead.score).toBe(55);
      expect(body.lead.scoreBreakdown).toEqual({ subtotal: 55, final: 55 });

      // State machine: queued then delivered.
      const calls = mockLeadUpdate.mock.calls;
      expect(calls.length).toBeGreaterThanOrEqual(2);
      expect(calls[0]![0]).toMatchObject({
        where: { id: 'lead-1' },
        data: expect.objectContaining({ webhookStatus: 'queued' }),
      });
      const last = calls[calls.length - 1]![0];
      expect(last).toMatchObject({
        where: { id: 'lead-1' },
        data: { webhookStatus: 'delivered', webhookLastError: null },
      });
    });

    it('marks lead failed_retrying on non-OK HTTP response then rethrows', async () => {
      global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });
      mockLeadUpdate.mockResolvedValue({});

      const job = createMockJob(sampleData, 0);
      await expect(processWebhookDelivery(job)).rejects.toThrow('Webhook returned HTTP 500');

      // queued (pre-fetch) + failed_retrying (on error) — 2 updates, no delivered.
      const calls = mockLeadUpdate.mock.calls;
      const statuses = calls.map((c) => (c[0] as { data: { webhookStatus: string } }).data.webhookStatus);
      expect(statuses).toContain('queued');
      expect(statuses).toContain('failed_retrying');
      expect(statuses).not.toContain('delivered');
      const failing = calls.find(
        (c) => (c[0] as { data: { webhookStatus: string } }).data.webhookStatus === 'failed_retrying',
      );
      expect(failing![0].data).toMatchObject({
        webhookLastError: 'Webhook returned HTTP 500',
        webhookRetryCount: 1,
      });
    });

    it('marks lead failed_retrying on network error then rethrows', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('Network unreachable'));
      mockLeadUpdate.mockResolvedValue({});

      const job = createMockJob(sampleData);
      await expect(processWebhookDelivery(job)).rejects.toThrow('Network unreachable');

      const statuses = mockLeadUpdate.mock.calls.map(
        (c) => (c[0] as { data: { webhookStatus: string } }).data.webhookStatus,
      );
      expect(statuses).toContain('failed_retrying');
      expect(statuses).not.toContain('delivered');
    });

    it('throws on URL validation failure (marks failed_retrying)', async () => {
      const { validateOutboundUrl } = await import('../../../lib/url-guard.js');
      vi.mocked(validateOutboundUrl).mockRejectedValueOnce(new Error('SSRF blocked'));
      global.fetch = vi.fn();
      mockLeadUpdate.mockResolvedValue({});

      const job = createMockJob(sampleData);
      await expect(processWebhookDelivery(job)).rejects.toThrow('SSRF blocked');
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('payload omits `source` when tenant has no webhookSourceName configured', async () => {
      global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      mockLeadUpdate.mockResolvedValue({});

      await processWebhookDelivery(createMockJob(sampleData));

      const init = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit;
      const body = JSON.parse(init.body as string);
      expect(body.source).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(body, 'source')).toBe(false);
    });

    it('payload includes `source` when tenant.config.integrations.webhookSourceName is set', async () => {
      mockLeadFindUnique.mockResolvedValueOnce({
        tenantId: 'tenant-1',
        tenant: { config: { integrations: { webhookSourceName: 'acme' } } },
      });
      global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      mockLeadUpdate.mockResolvedValue({});

      await processWebhookDelivery(createMockJob(sampleData));

      const init = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit;
      const body = JSON.parse(init.body as string);
      expect(body.source).toBe('acme');
      expect(body.event).toBe('lead_captured');
      expect(body.lead.id).toBe('lead-1');
    });

    it('payload omits `source` when webhookSourceName is an empty string', async () => {
      mockLeadFindUnique.mockResolvedValueOnce({
        tenantId: 'tenant-1',
        tenant: { config: { integrations: { webhookSourceName: '   ' } } },
      });
      global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      mockLeadUpdate.mockResolvedValue({});

      await processWebhookDelivery(createMockJob(sampleData));

      const init = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit;
      const body = JSON.parse(init.body as string);
      expect(Object.prototype.hasOwnProperty.call(body, 'source')).toBe(false);
    });

    it('payload omits `source` when tenant lookup fails (best-effort resolution)', async () => {
      mockLeadFindUnique.mockRejectedValueOnce(new Error('DB unreachable'));
      global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      mockLeadUpdate.mockResolvedValue({});

      await processWebhookDelivery(createMockJob(sampleData));

      // Dispatch still succeeds — worker swallows the tenant lookup failure.
      const init = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit;
      const body = JSON.parse(init.body as string);
      expect(Object.prototype.hasOwnProperty.call(body, 'source')).toBe(false);
    });

    it('retry path: queued → failed_retrying → queued → delivered', async () => {
      mockLeadUpdate.mockResolvedValue({});
      // First attempt fails
      global.fetch = vi.fn().mockResolvedValueOnce({ ok: false, status: 503 });
      const firstJob = createMockJob(sampleData, 0);
      await expect(processWebhookDelivery(firstJob)).rejects.toThrow();

      // Second attempt succeeds
      (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: true, status: 200 });
      const secondJob = createMockJob(sampleData, 1);
      await processWebhookDelivery(secondJob);

      const statuses = mockLeadUpdate.mock.calls.map(
        (c) => (c[0] as { data: { webhookStatus: string } }).data.webhookStatus,
      );
      // Expected sequence: queued, failed_retrying, queued, delivered.
      expect(statuses.filter((s) => s === 'queued').length).toBe(2);
      expect(statuses).toContain('failed_retrying');
      expect(statuses[statuses.length - 1]).toBe('delivered');

      // Idempotency-Key differs across attempts.
      const calls = (global.fetch as ReturnType<typeof vi.fn>).mock.calls;
      const init1 = calls[0]![1] as { headers: Record<string, string> };
      const init2 = calls[1]![1] as { headers: Record<string, string> };
      expect(init1.headers['Idempotency-Key']).toBe('lead-lead-1-0');
      expect(init2.headers['Idempotency-Key']).toBe('lead-lead-1-1');
    });
  });

  describe('enqueueWebhook', () => {
    it('adds job to webhook queue with retry config and marks queued', async () => {
      mockLeadUpdate.mockResolvedValue({});
      const jobId = await enqueueWebhook(sampleData);

      expect(jobId).toBe('job-1');
      expect(mockQueueAdd).toHaveBeenCalledWith(
        'webhook-delivery',
        expect.objectContaining({
          ...sampleData,
          enqueuedAt: expect.any(Number),
        }),
        {
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: { count: 100 },
          removeOnFail: { count: 500 },
        },
      );
      expect(mockLeadUpdate).toHaveBeenCalledWith({
        where: { id: 'lead-1' },
        data: expect.objectContaining({ webhookStatus: 'queued', webhookLastError: null }),
      });
    });
  });

  describe('terminal failure (dead)', () => {
    it('marks webhook_status=dead and invokes onDeadHook after max retries', async () => {
      // Update returns tenantId so the dead path can label metrics.
      mockLeadUpdate.mockResolvedValue({ tenantId: 'tenant-1' });
      const deadSpy = vi.fn();
      setOnDeadHook(deadSpy);

      startWebhookWorker();
      const failedHandler = workerListeners['failed'];
      expect(failedHandler).toBeDefined();

      const terminalJob = createMockJob(
        { ...sampleData, enqueuedAt: Date.now() - 1000 },
        3,
      );
      failedHandler!(terminalJob, new Error('Timed out after 3 tries'));

      // The handler schedules an async update — flush microtasks.
      await new Promise((r) => setImmediate(r));

      const deadCall = mockLeadUpdate.mock.calls.find(
        (c) => (c[0] as { data: { webhookStatus: string } }).data.webhookStatus === 'dead',
      );
      expect(deadCall).toBeDefined();
      expect(deadCall![0]).toMatchObject({
        where: { id: 'lead-1' },
        data: {
          webhookStatus: 'dead',
          webhookLastError: 'Timed out after 3 tries',
        },
      });

      expect(deadSpy).toHaveBeenCalledTimes(1);
      expect(deadSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'lead-1',
          tenantId: 'tenant-1',
          email: 'user@test.com',
          webhookUrl: 'https://hooks.example.com/leads',
          lastError: 'Timed out after 3 tries',
          retryCount: 3,
        }),
      );

      // Metric: outcome=dead observation is present for tenant-1.
      const histo = await leadWebhookDeliveryDuration.get();
      const dead = histo.values.find(
        (v) =>
          v.labels['outcome'] === 'dead' &&
          v.labels['tenant_id'] === 'tenant-1' &&
          v.metricName === 'lead_webhook_delivery_duration_seconds_count',
      );
      expect(dead?.value).toBe(1);

      // Reset hook for other tests.
      setOnDeadHook(() => {});
    });
  });
});
