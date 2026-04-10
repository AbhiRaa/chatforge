import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const mockGetAnalyticsData = vi.fn().mockResolvedValue({ data: [] });

vi.mock('../admin.service.js', () => ({
  AdminService: vi.fn().mockImplementation(() => ({
    getAnalyticsData: mockGetAnalyticsData,
  })),
}));

import { AdminController } from '../admin.controller.js';
import { AdminService } from '../admin.service.js';

function createMockReq(query: Record<string, string> = {}): Partial<Request> {
  return {
    user: { userId: 'user-1', tenantId: 'tenant-1', role: 'owner' },
    query,
  } as Partial<Request>;
}

function createMockRes(): Partial<Response> {
  const res: Partial<Response> = {
    status: vi.fn().mockReturnThis() as unknown as Response['status'],
    json: vi.fn().mockReturnThis() as unknown as Response['json'],
  };
  return res;
}

describe('AdminController.getAnalytics days clamping', () => {
  let controller: AdminController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new AdminController(new AdminService() as unknown as InstanceType<typeof AdminService>);
  });

  it('should default to 30 days when no param provided', async () => {
    const req = createMockReq({});
    const res = createMockRes();
    await controller.getAnalytics(req as Request, res as Response);
    expect(mockGetAnalyticsData).toHaveBeenCalledWith('tenant-1', 30);
  });

  it('should default to 30 then clamp when days is 0 (falsy)', async () => {
    const req = createMockReq({ days: '0' });
    const res = createMockRes();
    await controller.getAnalytics(req as Request, res as Response);
    // Number('0') || 30 => 30 (0 is falsy), then clamped to 30
    expect(mockGetAnalyticsData).toHaveBeenCalledWith('tenant-1', 30);
  });

  it('should clamp negative days to 1', async () => {
    const req = createMockReq({ days: '-10' });
    const res = createMockRes();
    await controller.getAnalytics(req as Request, res as Response);
    // Number('-10') || 30 => -10 (truthy), then Math.max(-10, 1) => 1
    expect(mockGetAnalyticsData).toHaveBeenCalledWith('tenant-1', 1);
  });

  it('should clamp days to maximum of 365', async () => {
    const req = createMockReq({ days: '1000' });
    const res = createMockRes();
    await controller.getAnalytics(req as Request, res as Response);
    expect(mockGetAnalyticsData).toHaveBeenCalledWith('tenant-1', 365);
  });

  it('should accept valid days within range', async () => {
    const req = createMockReq({ days: '7' });
    const res = createMockRes();
    await controller.getAnalytics(req as Request, res as Response);
    expect(mockGetAnalyticsData).toHaveBeenCalledWith('tenant-1', 7);
  });

  it('should default to 30 for NaN days', async () => {
    const req = createMockReq({ days: 'abc' });
    const res = createMockRes();
    await controller.getAnalytics(req as Request, res as Response);
    expect(mockGetAnalyticsData).toHaveBeenCalledWith('tenant-1', 30);
  });
});
