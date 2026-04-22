import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const mockGetUsageHistory = vi.fn().mockResolvedValue([]);
const mockGetRealtimeUsage = vi.fn().mockResolvedValue({ messages: 0, tokens: 0 });
const mockRecomputeStorage = vi.fn().mockResolvedValue(undefined);

vi.mock('../usage.service.js', () => ({
  UsageService: vi.fn().mockImplementation(() => ({
    getUsageHistory: mockGetUsageHistory,
    getRealtimeUsage: mockGetRealtimeUsage,
    recomputeStorage: mockRecomputeStorage,
  })),
}));

import { UsageController } from '../usage.controller.js';
import { UsageService } from '../usage.service.js';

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

describe('UsageController.getUsage days clamping', () => {
  let controller: UsageController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new UsageController(new UsageService() as unknown as InstanceType<typeof UsageService>);
  });

  it('should default to 30 days when no param provided', async () => {
    const req = createMockReq({});
    const res = createMockRes();
    await controller.getUsage(req as Request, res as Response);
    expect(mockGetUsageHistory).toHaveBeenCalledWith('tenant-1', 30);
  });

  it('should default to 30 then clamp when days is 0 (falsy)', async () => {
    const req = createMockReq({ days: '0' });
    const res = createMockRes();
    await controller.getUsage(req as Request, res as Response);
    // Number('0') || 30 => 30 (0 is falsy), then clamped to 30
    expect(mockGetUsageHistory).toHaveBeenCalledWith('tenant-1', 30);
  });

  it('should clamp days to maximum of 365', async () => {
    const req = createMockReq({ days: '999' });
    const res = createMockRes();
    await controller.getUsage(req as Request, res as Response);
    expect(mockGetUsageHistory).toHaveBeenCalledWith('tenant-1', 365);
  });

  it('should default to 30 for NaN days', async () => {
    const req = createMockReq({ days: 'notanumber' });
    const res = createMockRes();
    await controller.getUsage(req as Request, res as Response);
    expect(mockGetUsageHistory).toHaveBeenCalledWith('tenant-1', 30);
  });
});
