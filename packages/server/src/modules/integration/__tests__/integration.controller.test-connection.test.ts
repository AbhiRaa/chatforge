import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const { mockTestConnection } = vi.hoisted(() => ({
  mockTestConnection: vi.fn(),
}));

vi.mock('../integration.test-connection.js', () => ({
  testWooCommerceConnection: mockTestConnection,
}));

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({ tenant: { findUnique: vi.fn() } }),
}));

vi.mock('../sync.worker.js', () => ({ triggerProductSync: vi.fn() }));
vi.mock('../content-sync.worker.js', () => ({ triggerContentSync: vi.fn() }));
vi.mock('../../../lib/queue/index.js', () => ({
  QUEUE_NAMES: { PRODUCT_SYNC: 'product-sync' },
  getQueue: () => ({ getJobs: vi.fn() }),
}));

import { IntegrationController } from '../integration.controller.js';

function createMockReq(body: unknown): Partial<Request> {
  return { body } as Partial<Request>;
}

function createMockRes(): Partial<Response> {
  const res: Partial<Response> = {
    status: vi.fn().mockReturnThis() as unknown as Response['status'],
    json: vi.fn().mockReturnThis() as unknown as Response['json'],
  };
  return res;
}

describe('IntegrationController.testConnection', () => {
  let controller: IntegrationController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new IntegrationController();
  });

  const validBody = {
    url: 'https://store.example.com',
    consumerKey: 'ck_1234567890abcdef',
    consumerSecret: 'cs_1234567890abcdef',
  };

  it('should return 200 with ok:true on successful probe', async () => {
    mockTestConnection.mockResolvedValue({
      ok: true,
      storeName: 'Test Store',
      productCount: 42,
    });

    const req = createMockReq(validBody);
    const res = createMockRes();

    await controller.testConnection(req as Request, res as Response);

    expect(mockTestConnection).toHaveBeenCalledWith(validBody);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      ok: true,
      storeName: 'Test Store',
      productCount: 42,
    });
  });

  it('should return 200 with ok:false reason:invalid_credentials on 401', async () => {
    mockTestConnection.mockResolvedValue({
      ok: false,
      reason: 'invalid_credentials',
      message: 'API keys rejected',
    });

    const req = createMockReq(validBody);
    const res = createMockRes();

    await controller.testConnection(req as Request, res as Response);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      ok: false,
      reason: 'invalid_credentials',
      message: 'API keys rejected',
    });
  });

  it('should return 200 with ok:false reason:unreachable on network error', async () => {
    mockTestConnection.mockResolvedValue({
      ok: false,
      reason: 'unreachable',
      message: 'Could not reach the site',
    });

    const req = createMockReq(validBody);
    const res = createMockRes();

    await controller.testConnection(req as Request, res as Response);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ ok: false, reason: 'unreachable' }),
    );
  });

  it('should return 400 when body is invalid (empty consumerKey)', async () => {
    const req = createMockReq({
      url: 'https://store.example.com',
      consumerKey: '',
      consumerSecret: 'cs_1234567890abcdef',
    });
    const res = createMockRes();

    await controller.testConnection(req as Request, res as Response);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockTestConnection).not.toHaveBeenCalled();
  });

  it('should return 400 when url is not a URL', async () => {
    const req = createMockReq({
      url: 'not-a-url',
      consumerKey: 'ck_1234567890abcdef',
      consumerSecret: 'cs_1234567890abcdef',
    });
    const res = createMockRes();

    await controller.testConnection(req as Request, res as Response);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockTestConnection).not.toHaveBeenCalled();
  });

  it('should return 400 when body is null', async () => {
    const req = createMockReq(null);
    const res = createMockRes();

    await controller.testConnection(req as Request, res as Response);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockTestConnection).not.toHaveBeenCalled();
  });
});
