import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const mockGetAnalyticsData = vi.fn().mockResolvedValue({ data: [] });
const mockListLeadMismatches = vi.fn().mockResolvedValue({ mismatches: [], total: 0 });

vi.mock('../admin.service.js', () => ({
  AdminService: vi.fn().mockImplementation(() => ({
    getAnalyticsData: mockGetAnalyticsData,
    listLeadMismatches: mockListLeadMismatches,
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

describe('AdminController.getLeadMismatches', () => {
  let controller: AdminController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new AdminController(new AdminService() as unknown as InstanceType<typeof AdminService>);
  });

  it('uses default limit=50, offset=0 when no params provided', async () => {
    const req = createMockReq({});
    const res = createMockRes();
    await controller.getLeadMismatches(req as Request, res as Response);
    expect(mockListLeadMismatches).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      limit: 50,
      offset: 0,
    });
  });

  it('caps limit at 200', async () => {
    const req = createMockReq({ limit: '500', offset: '10' });
    const res = createMockRes();
    await expect(
      controller.getLeadMismatches(req as Request, res as Response),
    ).rejects.toThrow();
  });

  it('accepts valid limit/offset/field/since', async () => {
    const req = createMockReq({
      limit: '100',
      offset: '5',
      field: 'phone',
      since: '2026-04-01T00:00:00.000Z',
    });
    const res = createMockRes();
    await controller.getLeadMismatches(req as Request, res as Response);
    const call = mockListLeadMismatches.mock.calls[0]![0];
    expect(call.tenantId).toBe('tenant-1');
    expect(call.limit).toBe(100);
    expect(call.offset).toBe(5);
    expect(call.field).toBe('phone');
    expect(call.since).toBeInstanceOf(Date);
  });

  it('rejects invalid field value', async () => {
    const req = createMockReq({ field: 'organization' });
    const res = createMockRes();
    await expect(
      controller.getLeadMismatches(req as Request, res as Response),
    ).rejects.toThrow();
  });
});
