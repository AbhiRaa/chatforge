import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const mockGetConfigByApiKey = vi.fn();

vi.mock('../widget.service.js', () => ({
  WidgetService: vi.fn().mockImplementation(() => ({
    getConfigByApiKey: mockGetConfigByApiKey,
  })),
}));

import { WidgetController } from '../widget.controller.js';
import { WidgetService } from '../widget.service.js';

function createMockReq(
  query: Record<string, unknown> = {},
  headers: Record<string, string> = {},
): Partial<Request> {
  return { query, headers } as Partial<Request>;
}

function createMockRes(): Partial<Response> {
  const res: Partial<Response> = {
    status: vi.fn().mockReturnThis() as unknown as Response['status'],
    json: vi.fn().mockReturnThis() as unknown as Response['json'],
    setHeader: vi.fn() as unknown as Response['setHeader'],
  };
  return res;
}

describe('WidgetController', () => {
  let controller: WidgetController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new WidgetController(new WidgetService() as unknown as InstanceType<typeof WidgetService>);
  });

  describe('getConfig', () => {
    it('should return 200 with widget config and cache headers', async () => {
      const config = {
        tenantName: 'Test Store',
        botName: 'Test Bot',
        theme: { primaryColor: '#009688', secondaryColor: '#f5f7fa', fontFamily: 'inherit', borderRadius: '14px' },
        welcomeMessage: 'Hi!',
        quickActions: [],
      };
      mockGetConfigByApiKey.mockResolvedValue(config);

      const req = createMockReq({ key: 'pk_test_key' });
      const res = createMockRes();

      await controller.getConfig(req as Request, res as Response);

      expect(mockGetConfigByApiKey).toHaveBeenCalledWith('pk_test_key', undefined);
      expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'public, max-age=10, must-revalidate');
      expect(res.setHeader).toHaveBeenCalledWith('Access-Control-Allow-Origin', '*');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(config);
    });

    it('should return 400 when key query param is missing', async () => {
      const req = createMockReq({});
      const res = createMockRes();

      await controller.getConfig(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: 'API key required (key query param)' });
      expect(mockGetConfigByApiKey).not.toHaveBeenCalled();
    });

    it('should return 400 when key is not a string', async () => {
      const req = createMockReq({ key: ['array', 'value'] });
      const res = createMockRes();

      await controller.getConfig(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(mockGetConfigByApiKey).not.toHaveBeenCalled();
    });

    it('should pass through darkMode when present in service response', async () => {
      const config = {
        tenantName: 'Test Store',
        botName: 'Test Bot',
        theme: { primaryColor: '#009688', secondaryColor: '#f5f7fa', fontFamily: 'inherit', borderRadius: '14px' },
        welcomeMessage: 'Hi!',
        quickActions: [],
        darkMode: 'dark' as const,
      };
      mockGetConfigByApiKey.mockResolvedValue(config);

      const req = createMockReq({ key: 'pk_test_key' });
      const res = createMockRes();

      await controller.getConfig(req as Request, res as Response);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ darkMode: 'dark' }));
    });

    it('should propagate service errors', async () => {
      mockGetConfigByApiKey.mockRejectedValue(new Error('Tenant not found'));

      const req = createMockReq({ key: 'pk_invalid' });
      const res = createMockRes();

      await expect(controller.getConfig(req as Request, res as Response)).rejects.toThrow('Tenant not found');
    });

    it('returns 401 API_KEY_EXPIRED when service throws AppError for expiry', async () => {
      const { AppError } = await import('../../../lib/errors.js');
      mockGetConfigByApiKey.mockRejectedValue(
        new AppError('API key expired', 401, 'API_KEY_EXPIRED'),
      );

      const req = createMockReq({ key: 'pk_stale' }, { origin: 'https://acme.com' });
      const res = createMockRes();
      await controller.getConfig(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: 'API key expired',
        code: 'API_KEY_EXPIRED',
      });
    });

    it('returns 401 ORIGIN_NOT_ALLOWED when service throws AppError for origin', async () => {
      const { AppError } = await import('../../../lib/errors.js');
      mockGetConfigByApiKey.mockRejectedValue(
        new AppError('Origin not allowed for this API key', 401, 'ORIGIN_NOT_ALLOWED'),
      );

      const req = createMockReq({ key: 'pk_pinned' }, { origin: 'https://evil.com' });
      const res = createMockRes();
      await controller.getConfig(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Origin not allowed for this API key',
        code: 'ORIGIN_NOT_ALLOWED',
      });
    });

    it('forwards the origin header to the service', async () => {
      mockGetConfigByApiKey.mockResolvedValue({
        tenantName: 't',
        botName: 'b',
        theme: { primaryColor: '#000', secondaryColor: '#fff', fontFamily: 'x', borderRadius: '8px' },
        welcomeMessage: 'hi',
        quickActions: [],
      });
      const req = createMockReq({ key: 'pk_x' }, { origin: 'https://allowed.com' });
      const res = createMockRes();
      await controller.getConfig(req as Request, res as Response);
      expect(mockGetConfigByApiKey).toHaveBeenCalledWith('pk_x', 'https://allowed.com');
    });
  });
});
