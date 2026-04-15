import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockLeadFindFirst = vi.fn();
const mockLeadCreate = vi.fn();
const mockLeadUpdate = vi.fn();
const mockLeadFindMany = vi.fn();
const mockLeadCount = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    lead: {
      findFirst: mockLeadFindFirst,
      create: mockLeadCreate,
      update: mockLeadUpdate,
      findMany: mockLeadFindMany,
      count: mockLeadCount,
    },
  }),
}));

vi.mock('@chatforge/core', () => ({
  generateId: () => 'test-uuid',
}));

const mockEnqueueWebhook = vi.fn().mockResolvedValue('job-1');

vi.mock('../webhook.worker.js', () => ({
  enqueueWebhook: (...args: unknown[]) => mockEnqueueWebhook(...args),
}));

import { LeadService } from '../lead.service.js';

describe('LeadService', () => {
  let service: LeadService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new LeadService();
  });

  describe('capture', () => {
    it('creates a new lead with email', async () => {
      mockLeadFindFirst.mockResolvedValue(null);
      mockLeadCreate.mockResolvedValue({
        id: 'test-uuid',
        tenantId: 'tenant-1',
        email: 'user@test.com',
        name: null,
        phone: null,
        source: 'chat',
        type: 'warm',
        priority: 'low',
        tags: [],
        productInterests: [],
      });

      const result = await service.capture({
        tenantId: 'tenant-1',
        email: 'user@test.com',
      });

      expect(result.id).toBe('test-uuid');
      expect(mockLeadCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            tenantId: 'tenant-1',
            email: 'user@test.com',
            source: 'chat',
            // email alone = 15pts → warm/low under scorer
            type: 'warm',
            priority: 'low',
            score: 15,
          }),
        }),
      );
    });

    it('creates a warm lead without email', async () => {
      mockLeadFindFirst.mockResolvedValue(null);
      mockLeadCreate.mockResolvedValue({
        id: 'test-uuid',
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        email: null,
        name: null,
        phone: null,
        source: 'chat',
        type: 'warm',
        priority: 'normal',
      });

      const result = await service.capture({
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        productInterests: ['stethoscope'],
      });

      expect(result.id).toBe('test-uuid');
      expect(mockLeadCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            tenantId: 'tenant-1',
            type: 'warm',
            visitorId: 'v-1',
          }),
        }),
      );
    });

    it('auto-detects customer type from customerData', async () => {
      mockLeadFindFirst.mockResolvedValue(null);
      mockLeadCreate.mockResolvedValue({
        id: 'test-uuid',
        tenantId: 'tenant-1',
        type: 'customer',
      });

      await service.capture({
        tenantId: 'tenant-1',
        email: 'customer@test.com',
        customerData: {
          wcCustomerId: 123,
          email: 'customer@test.com',
          firstName: 'John',
        },
      });

      expect(mockLeadCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            type: 'customer',
          }),
        }),
      );
    });

    it('b2b type derives from bulkInquiry signal', async () => {
      mockLeadFindFirst.mockResolvedValue(null);
      mockLeadCreate.mockResolvedValue({
        id: 'test-uuid',
        tenantId: 'tenant-1',
        type: 'b2b',
      });

      await service.capture({
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        bulkInquiry: true,
      });

      expect(mockLeadCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            type: 'b2b',
          }),
        }),
      );
    });

    it('updates existing lead instead of creating duplicate', async () => {
      mockLeadFindFirst.mockResolvedValue({
        id: 'existing-lead',
        email: 'user@test.com',
        phone: null,
        name: null,
        type: 'contact',
        priority: 'normal',
        tags: [],
        productInterests: [],
        webhookStatus: 'none',
        webhookRetryCount: 0,
        visitorId: null,
        interestedProduct: null,
      });
      mockLeadUpdate.mockResolvedValue({
        id: 'existing-lead',
        email: 'user@test.com',
        name: 'John',
      });

      const result = await service.capture({
        tenantId: 'tenant-1',
        email: 'user@test.com',
        name: 'John',
      });

      expect(result.id).toBe('existing-lead');
      expect(mockLeadCreate).not.toHaveBeenCalled();
      expect(mockLeadUpdate).toHaveBeenCalledWith({
        where: { id: 'existing-lead' },
        data: expect.objectContaining({ name: 'John' }),
      });
    });

    it('recomputes type on update as signals accumulate (warm → contact)', async () => {
      // Existing warm lead: 1 product interest (5pts). Add phone + oosWithContact
      // + ×1 productInterest → 20+15+5 = 40pts → contact/normal.
      mockLeadFindFirst.mockResolvedValue({
        id: 'existing-lead',
        email: null,
        phone: null,
        name: null,
        organization: null,
        type: 'warm',
        priority: 'low',
        tags: [],
        productInterests: ['stethoscope'],
        webhookStatus: 'none',
        webhookRetryCount: 0,
        visitorId: 'v-1',
        interestedProduct: null,
        score: 5,
      });
      mockLeadUpdate.mockResolvedValue({ id: 'existing-lead', type: 'contact' });

      await service.capture({
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        phone: '+919013788696',
        oosWithContact: true,
      });

      expect(mockLeadUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            type: 'contact',
            priority: 'normal',
            score: 40,
            phone: '+919013788696',
          }),
        }),
      );
    });

    it('merges productInterests arrays on update', async () => {
      mockLeadFindFirst.mockResolvedValue({
        id: 'existing-lead',
        email: 'user@test.com',
        phone: null,
        name: null,
        type: 'contact',
        priority: 'normal',
        tags: [],
        productInterests: ['stethoscope'],
        webhookStatus: 'none',
        webhookRetryCount: 0,
        visitorId: null,
        interestedProduct: null,
      });
      mockLeadUpdate.mockResolvedValue({ id: 'existing-lead' });

      await service.capture({
        tenantId: 'tenant-1',
        email: 'user@test.com',
        productInterests: ['oximeter', 'stethoscope'],
      });

      expect(mockLeadUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            productInterests: expect.arrayContaining(['stethoscope', 'oximeter']),
          }),
        }),
      );
    });

    it('always runs update for existing lead (no short-circuit — score may change)', async () => {
      // Removed the old short-circuit: every capture recomputes the score, even
      // for an "already-complete" lead, because new product interests or
      // intent signals can push the score over a threshold.
      const existingLead = {
        id: 'existing-lead',
        email: 'user@test.com',
        phone: '+919876543210',
        name: 'John',
        organization: null,
        type: 'contact',
        priority: 'normal',
        tags: [],
        productInterests: [],
        webhookStatus: 'delivered',
        webhookRetryCount: 0,
        visitorId: 'v-1',
        interestedProduct: null,
        score: 40,
      };
      mockLeadFindFirst.mockResolvedValue(existingLead);
      mockLeadUpdate.mockResolvedValue({ ...existingLead });

      await service.capture({
        tenantId: 'tenant-1',
        email: 'user@test.com',
      });

      expect(mockLeadCreate).not.toHaveBeenCalled();
      expect(mockLeadUpdate).toHaveBeenCalled();
    });

    it('enqueues webhook when URL configured', async () => {
      mockLeadFindFirst.mockResolvedValue(null);
      mockLeadCreate.mockResolvedValue({
        id: 'test-uuid',
        email: 'user@test.com',
        name: null,
        phone: null,
        interestedProduct: null,
        type: 'contact',
        priority: 'normal',
        tags: [],
        productInterests: [],
        visitorId: null,
      });

      await service.capture({
        tenantId: 'tenant-1',
        email: 'user@test.com',
        webhookUrl: 'https://hooks.example.com/leads',
      });

      expect(mockEnqueueWebhook).toHaveBeenCalledWith(
        expect.objectContaining({
          leadId: 'test-uuid',
          webhookUrl: 'https://hooks.example.com/leads',
          lead: expect.objectContaining({
            id: 'test-uuid',
            email: 'user@test.com',
          }),
        }),
      );
    });

    it('handles webhook enqueue failure gracefully', async () => {
      mockLeadFindFirst.mockResolvedValue(null);
      mockLeadCreate.mockResolvedValue({
        id: 'test-uuid',
        email: 'user@test.com',
        name: null,
        phone: null,
        interestedProduct: null,
        type: 'contact',
        priority: 'normal',
        tags: [],
        productInterests: [],
        visitorId: null,
      });

      mockEnqueueWebhook.mockRejectedValueOnce(new Error('Redis unavailable'));

      // Should not throw — enqueue failure is caught
      await expect(
        service.capture({
          tenantId: 'tenant-1',
          email: 'user@test.com',
          webhookUrl: 'https://hooks.example.com/leads',
        }),
      ).resolves.toBeDefined();
    });
  });

  describe('list', () => {
    it('returns paginated leads', async () => {
      mockLeadFindMany.mockResolvedValue([
        { id: 'lead-1', email: 'a@test.com' },
        { id: 'lead-2', email: 'b@test.com' },
      ]);
      mockLeadCount.mockResolvedValue(10);

      const result = await service.list('tenant-1', 2, 0);

      expect(result.leads).toHaveLength(2);
      expect(result.total).toBe(10);
      expect(mockLeadFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tenantId: 'tenant-1' },
          take: 2,
          skip: 0,
        }),
      );
    });

    it('applies type filter', async () => {
      mockLeadFindMany.mockResolvedValue([]);
      mockLeadCount.mockResolvedValue(0);

      await service.list('tenant-1', 50, 0, { type: 'b2b' });

      expect(mockLeadFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tenantId: 'tenant-1', type: 'b2b' },
        }),
      );
    });

    it('applies tag filter', async () => {
      mockLeadFindMany.mockResolvedValue([]);
      mockLeadCount.mockResolvedValue(0);

      await service.list('tenant-1', 50, 0, { tag: 'bulk_inquiry' });

      expect(mockLeadFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tenantId: 'tenant-1', tags: { has: 'bulk_inquiry' } },
        }),
      );
    });
  });
});
