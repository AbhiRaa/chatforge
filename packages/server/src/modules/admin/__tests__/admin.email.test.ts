import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const mockEnv = {
  BREVO_API_KEY: undefined as string | undefined,
  SMTP_HOST: undefined as string | undefined,
  SMTP_USER: undefined as string | undefined,
  SMTP_PASS: undefined as string | undefined,
  EMAIL_FROM_ADDRESS: 'noreply@chatforge.dev',
  EMAIL_DOMAIN: 'mail.chatforge.dev',
  API_BASE_URL: 'http://localhost:3000',
};

const mockSend = vi.fn();
const mockProviderName: { value: 'brevo' | 'smtp' | 'log-only' | 'mock' } = {
  value: 'mock',
};

const mockTenant = {
  id: 'tenant-1',
  name: 'Acme Widgets',
  slug: 'acme',
  config: {},
};
const mockUser = {
  id: 'user-1',
  name: 'Owner',
  email: 'owner@acme.local',
};

const mockTenantFindUnique = vi.fn().mockResolvedValue(mockTenant);
const mockUserFindUnique = vi.fn().mockResolvedValue(mockUser);

vi.mock('../../../config/env.js', () => ({ parseEnv: () => mockEnv }));

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    tenant: { findUnique: mockTenantFindUnique },
    user: { findUnique: mockUserFindUnique },
  }),
}));

vi.mock('../../email/email.module.js', () => ({
  getEmailProvider: () => ({
    get name() {
      return mockProviderName.value;
    },
    send: mockSend,
  }),
}));

vi.mock('../admin.service.js', () => ({
  AdminService: vi.fn().mockImplementation(() => ({})),
}));

import { AdminController } from '../admin.controller.js';
import { AdminService } from '../admin.service.js';

function createMockReq(): Partial<Request> {
  return {
    user: { userId: 'user-1', tenantId: 'tenant-1', role: 'owner' },
  } as Partial<Request>;
}

function createMockRes(): Partial<Response> {
  return {
    status: vi.fn().mockReturnThis() as unknown as Response['status'],
    json: vi.fn().mockReturnThis() as unknown as Response['json'],
  };
}

describe('AdminController email endpoints', () => {
  let controller: AdminController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new AdminController(new AdminService() as unknown as InstanceType<typeof AdminService>);
    mockEnv.BREVO_API_KEY = undefined;
    mockEnv.SMTP_HOST = undefined;
    mockEnv.SMTP_USER = undefined;
    mockEnv.SMTP_PASS = undefined;
    mockProviderName.value = 'log-only';
    mockSend.mockResolvedValue({ messageId: 'brevo-1', provider: 'brevo' });
    mockTenantFindUnique.mockResolvedValue(mockTenant);
    mockUserFindUnique.mockResolvedValue(mockUser);
  });

  describe('getEmailStatus', () => {
    it('reports brevoConfigured=false + log-only provider when neither env set', async () => {
      const req = createMockReq();
      const res = createMockRes();
      await controller.getEmailStatus(req as Request, res as Response);
      expect(res.json).toHaveBeenCalledWith({
        provider: 'log-only',
        brevoConfigured: false,
        smtpConfigured: false,
        fromAddress: 'noreply@chatforge.dev',
        emailDomain: 'mail.chatforge.dev',
      });
    });

    it('reports brevoConfigured=true + brevo provider when BREVO_API_KEY set', async () => {
      mockEnv.BREVO_API_KEY = 'brevo-secret';
      mockProviderName.value = 'brevo';
      const req = createMockReq();
      const res = createMockRes();
      await controller.getEmailStatus(req as Request, res as Response);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ provider: 'brevo', brevoConfigured: true }),
      );
    });

    it('never returns the raw BREVO_API_KEY', async () => {
      mockEnv.BREVO_API_KEY = 'super-secret-key';
      const req = createMockReq();
      const res = createMockRes();
      await controller.getEmailStatus(req as Request, res as Response);
      const jsonArg = (res.json as ReturnType<typeof vi.fn>).mock.calls[0]![0];
      expect(JSON.stringify(jsonArg)).not.toContain('super-secret-key');
    });
  });

  describe('sendTestEmail', () => {
    it('dispatches a test email to the acting admin and echoes provider info', async () => {
      mockProviderName.value = 'brevo';
      const req = createMockReq();
      const res = createMockRes();
      await controller.sendTestEmail(req as Request, res as Response);

      expect(mockSend).toHaveBeenCalledTimes(1);
      const sendArg = mockSend.mock.calls[0]![0];
      expect(sendArg.to.email).toBe('owner@acme.local');
      expect(sendArg.subject.startsWith('[Test]')).toBe(true);
      // Admin-kind sender stays ChatForge-branded
      expect(sendArg.from.name).toBe('ChatForge');
      expect(sendArg.tags).toEqual(['test-email']);

      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          ok: true,
          provider: 'brevo',
          to: 'owner@acme.local',
        }),
      );
    });

    it('bubbles provider failure as 502 EMAIL_TEST_SEND_FAILED', async () => {
      mockSend.mockRejectedValueOnce(new Error('brevo 500: bad key'));
      const req = createMockReq();
      const res = createMockRes();
      await expect(
        controller.sendTestEmail(req as Request, res as Response),
      ).rejects.toMatchObject({
        statusCode: 502,
        code: 'EMAIL_TEST_SEND_FAILED',
      });
    });

    it('404s when tenant is missing', async () => {
      mockTenantFindUnique.mockResolvedValueOnce(null);
      const req = createMockReq();
      const res = createMockRes();
      await expect(
        controller.sendTestEmail(req as Request, res as Response),
      ).rejects.toMatchObject({
        statusCode: 404,
        code: 'TENANT_NOT_FOUND',
      });
    });
  });
});
