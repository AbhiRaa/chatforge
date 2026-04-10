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

vi.mock('../../../lib/url-guard.js', () => ({
  validateOutboundUrl: vi.fn().mockResolvedValue(undefined),
}));

import { LeadService } from '../lead.service.js';

describe('LeadService', () => {
  let service: LeadService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new LeadService();
  });

  describe('capture', () => {
    it('creates a new lead', async () => {
      mockLeadFindFirst.mockResolvedValue(null);
      mockLeadCreate.mockResolvedValue({
        id: 'test-uuid',
        tenantId: 'tenant-1',
        email: 'user@test.com',
        name: null,
        phone: null,
        source: 'chat',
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
          }),
        }),
      );
    });

    it('updates existing lead instead of creating duplicate', async () => {
      mockLeadFindFirst.mockResolvedValue({
        id: 'existing-lead',
        email: 'user@test.com',
        webhookPushed: false,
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

    it('pushes to webhook when URL configured', async () => {
      mockLeadFindFirst.mockResolvedValue(null);
      mockLeadCreate.mockResolvedValue({
        id: 'test-uuid',
        email: 'user@test.com',
        name: null,
        phone: null,
        interestedProduct: null,
      });

      const mockFetch = vi.fn().mockResolvedValue({ ok: true });
      global.fetch = mockFetch;
      mockLeadUpdate.mockResolvedValue({});

      await service.capture({
        tenantId: 'tenant-1',
        email: 'user@test.com',
        webhookUrl: 'https://hooks.example.com/leads',
      });

      expect(mockFetch).toHaveBeenCalledWith(
        'https://hooks.example.com/leads',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      // Should mark as webhook pushed
      expect(mockLeadUpdate).toHaveBeenCalledWith({
        where: { id: 'test-uuid' },
        data: { webhookPushed: true },
      });
    });

    it('handles webhook failure gracefully', async () => {
      mockLeadFindFirst.mockResolvedValue(null);
      mockLeadCreate.mockResolvedValue({
        id: 'test-uuid',
        email: 'user@test.com',
        name: null,
        phone: null,
        interestedProduct: null,
      });

      global.fetch = vi.fn().mockRejectedValue(new Error('Network error'));

      // Should not throw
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
  });
});
