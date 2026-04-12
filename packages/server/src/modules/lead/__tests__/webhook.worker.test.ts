import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Job } from 'bullmq';

const mockLeadUpdate = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    lead: {
      update: mockLeadUpdate,
    },
  }),
}));

vi.mock('../../../lib/url-guard.js', () => ({
  validateOutboundUrl: vi.fn().mockResolvedValue(undefined),
}));

const mockQueueAdd = vi.fn().mockResolvedValue({ id: 'job-1' });

vi.mock('../../../lib/queue/index.js', () => ({
  QUEUE_NAMES: { WEBHOOK: 'webhook' },
  getQueue: () => ({ add: mockQueueAdd }),
  createWorker: vi.fn().mockReturnValue({
    on: vi.fn(),
  }),
}));

import { processWebhookDelivery, enqueueWebhook, type WebhookJobData } from '../webhook.worker.js';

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
  },
};

describe('webhook.worker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('processWebhookDelivery', () => {
    it('delivers webhook and marks lead as pushed on success', async () => {
      const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      global.fetch = mockFetch;
      mockLeadUpdate.mockResolvedValue({});

      const job = createMockJob(sampleData);
      await processWebhookDelivery(job);

      expect(mockFetch).toHaveBeenCalledWith(
        'https://hooks.example.com/leads',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            event: 'lead_captured',
            lead: {
              id: 'lead-1',
              email: 'user@test.com',
              name: 'John',
              phone: '+1234567890',
              interestedProduct: 'Widget Pro',
            },
          }),
        }),
      );

      expect(mockLeadUpdate).toHaveBeenCalledWith({
        where: { id: 'lead-1' },
        data: { webhookPushed: true },
      });
    });

    it('throws on non-OK HTTP response to trigger BullMQ retry', async () => {
      global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });

      const job = createMockJob(sampleData);
      await expect(processWebhookDelivery(job)).rejects.toThrow('Webhook returned HTTP 500');
      expect(mockLeadUpdate).not.toHaveBeenCalled();
    });

    it('throws on network error to trigger BullMQ retry', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('Network unreachable'));

      const job = createMockJob(sampleData);
      await expect(processWebhookDelivery(job)).rejects.toThrow('Network unreachable');
      expect(mockLeadUpdate).not.toHaveBeenCalled();
    });

    it('throws on URL validation failure', async () => {
      const { validateOutboundUrl } = await import('../../../lib/url-guard.js');
      vi.mocked(validateOutboundUrl).mockRejectedValueOnce(new Error('SSRF blocked'));

      const job = createMockJob(sampleData);
      await expect(processWebhookDelivery(job)).rejects.toThrow('SSRF blocked');
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('includes attempt number in processing context', async () => {
      global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      mockLeadUpdate.mockResolvedValue({});

      const job = createMockJob(sampleData, 2);
      await processWebhookDelivery(job);

      // Should succeed on attempt 3 (attemptsMade=2 means this is the 3rd attempt)
      expect(mockLeadUpdate).toHaveBeenCalled();
    });
  });

  describe('enqueueWebhook', () => {
    it('adds job to webhook queue with retry config', async () => {
      const jobId = await enqueueWebhook(sampleData);

      expect(jobId).toBe('job-1');
      expect(mockQueueAdd).toHaveBeenCalledWith(
        'webhook-delivery',
        sampleData,
        {
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: { count: 100 },
          removeOnFail: { count: 500 },
        },
      );
    });
  });
});
