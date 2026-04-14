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
        type: 'contact',
        priority: 'normal',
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
            type: 'contact',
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

    it('auto-detects b2b type from tags', async () => {
      mockLeadFindFirst.mockResolvedValue(null);
      mockLeadCreate.mockResolvedValue({
        id: 'test-uuid',
        tenantId: 'tenant-1',
        type: 'b2b',
      });

      await service.capture({
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        tags: ['bulk_inquiry'],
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
        webhookPushed: false,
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

    it('promotes type upward on update (warm -> contact)', async () => {
      mockLeadFindFirst.mockResolvedValue({
        id: 'existing-lead',
        email: null,
        phone: null,
        name: null,
        type: 'warm',
        priority: 'normal',
        tags: [],
        productInterests: ['stethoscope'],
        webhookPushed: false,
        visitorId: 'v-1',
        interestedProduct: null,
      });
      mockLeadUpdate.mockResolvedValue({
        id: 'existing-lead',
        type: 'contact',
      });

      await service.capture({
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        email: 'user@test.com',
      });

      expect(mockLeadUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            type: 'contact',
            email: 'user@test.com',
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
        webhookPushed: false,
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

    it('short-circuits for existing contact/customer with email+phone', async () => {
      const existingLead = {
        id: 'existing-lead',
        email: 'user@test.com',
        phone: '9876543210',
        name: 'John',
        type: 'contact',
        priority: 'normal',
        tags: [],
        productInterests: [],
        webhookPushed: true,
        visitorId: 'v-1',
        interestedProduct: null,
      };
      mockLeadFindFirst.mockResolvedValue(existingLead);

      const result = await service.capture({
        tenantId: 'tenant-1',
        email: 'user@test.com',
      });

      expect(result).toBe(existingLead);
      expect(mockLeadCreate).not.toHaveBeenCalled();
      expect(mockLeadUpdate).not.toHaveBeenCalled();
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
