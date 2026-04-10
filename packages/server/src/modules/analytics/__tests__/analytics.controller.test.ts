import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const mockTrack = vi.fn();
const mockQuery = vi.fn();

vi.mock('../analytics.service.js', () => ({
  AnalyticsService: vi.fn().mockImplementation(() => ({
    track: mockTrack,
    query: mockQuery,
  })),
}));

import { AnalyticsController } from '../analytics.controller.js';
import { AnalyticsService } from '../analytics.service.js';

function createMockReq(
  overrides: { body?: Record<string, unknown>; query?: Record<string, string>; user?: { userId: string; tenantId: string; role: string } } = {},
): Partial<Request> {
  return {
    body: overrides.body ?? {},
    query: overrides.query ?? {},
    user: overrides.user ?? { userId: 'user-1', tenantId: 'tenant-1', role: 'owner' },
  } as Partial<Request>;
}

function createMockRes(tenantId = 'tenant-1'): Partial<Response> {
  const res: Partial<Response> = {
    locals: { tenantId } as Record<string, unknown>,
    status: vi.fn().mockReturnThis() as unknown as Response['status'],
    json: vi.fn().mockReturnThis() as unknown as Response['json'],
  };
  return res;
}

describe('AnalyticsController', () => {
  let controller: AnalyticsController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new AnalyticsController(new AnalyticsService() as unknown as InstanceType<typeof AnalyticsService>);
  });

  describe('track', () => {
    it('should return 201 on successful event tracking', async () => {
      mockTrack.mockResolvedValue(undefined);

      const req = createMockReq({
        body: { eventType: 'page_view', payload: { page: '/home' } },
      });
      const res = createMockRes();

      await controller.track(req as Request, res as Response);

      expect(mockTrack).toHaveBeenCalledWith('tenant-1', {
        eventType: 'page_view',
        payload: { page: '/home' },
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({ ok: true });
    });

    it('should throw ZodError when eventType is missing', async () => {
      const req = createMockReq({
        body: { payload: {} },
      });
      const res = createMockRes();

      await expect(controller.track(req as Request, res as Response)).rejects.toThrow();
    });

    it('should throw ZodError when eventType is empty', async () => {
      const req = createMockReq({
        body: { eventType: '' },
      });
      const res = createMockRes();

      await expect(controller.track(req as Request, res as Response)).rejects.toThrow();
    });
  });

  describe('query', () => {
    it('should return 200 with analytics results', async () => {
      const result = { events: [{ id: 'e1', eventType: 'chat_start' }], total: 1 };
      mockQuery.mockResolvedValue(result);

      const req = createMockReq({
        query: {
          startDate: '2024-01-01',
          endDate: '2024-01-31',
        },
      });
      const res = createMockRes();

      await controller.query(req as Request, res as Response);

      expect(mockQuery).toHaveBeenCalledWith('tenant-1', {
        startDate: expect.any(Date),
        endDate: expect.any(Date),
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(result);
    });

    it('should pass eventType filter when provided', async () => {
      mockQuery.mockResolvedValue({ events: [], total: 0 });

      const req = createMockReq({
        query: {
          startDate: '2024-01-01',
          endDate: '2024-01-31',
          eventType: 'chat_start',
        },
      });
      const res = createMockRes();

      await controller.query(req as Request, res as Response);

      expect(mockQuery).toHaveBeenCalledWith('tenant-1', {
        startDate: expect.any(Date),
        endDate: expect.any(Date),
        eventType: 'chat_start',
      });
    });

    it('should throw ZodError when startDate is missing', async () => {
      const req = createMockReq({
        query: { endDate: '2024-01-31' },
      });
      const res = createMockRes();

      await expect(controller.query(req as Request, res as Response)).rejects.toThrow();
    });
  });
});
