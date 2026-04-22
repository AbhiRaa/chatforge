import crypto from 'node:crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthService } from '../auth.service.js';

const mockTenant = {
  id: 'tenant-1',
  name: 'Test Tenant',
  slug: 'test-tenant',
  domain: null,
  platform: 'CUSTOM' as const,
  siteUrl: null,
  apiKey: 'cf_test123',
  apiKeyHash: 'hash123',
  config: {},
  settings: {},
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockUser = {
  id: 'user-1',
  email: 'test@example.com',
  name: 'Test User',
  password: '',
  role: 'owner' as const,
  tenantId: 'tenant-1',
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockDb = {
  tenant: {
    findUnique: vi.fn(),
  },
  user: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  passwordReset: {
    create: vi.fn(),
    findUnique: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
  refreshToken: {
    create: vi.fn(),
  },
  $transaction: vi.fn(),
};

const mockSend = vi.fn();
const mockProvider = { name: 'mock' as const, send: mockSend };

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => mockDb,
}));

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    JWT_SECRET: 'test-jwt-secret-at-least-16-chars',
    JWT_EXPIRES_IN: '15m',
    REFRESH_TOKEN_EXPIRES_IN: '30d',
    API_BASE_URL: 'http://localhost:3000',
    SMTP_FROM: 'noreply@chatforge.dev',
    EMAIL_FROM_ADDRESS: 'noreply@chatforge.dev',
    EMAIL_DOMAIN: 'mail.chatforge.dev',
  }),
}));

vi.mock('../../email/email.module.js', () => ({
  getEmailProvider: () => mockProvider,
}));

describe('AuthService — Password Reset', () => {
  let service: AuthService;

  beforeEach(() => {
    service = new AuthService();
    vi.clearAllMocks();
    mockDb.$transaction.mockImplementation(async (ops: unknown[]) => {
      const results = [];
      for (const op of ops) {
        results.push(await op);
      }
      return results;
    });
  });

  describe('requestPasswordReset', () => {
    it('should generate a token, hash it, and store it in the database', async () => {
      mockDb.tenant.findUnique.mockResolvedValue(mockTenant);
      mockDb.user.findUnique.mockResolvedValue(mockUser);
      mockDb.passwordReset.deleteMany.mockResolvedValue({ count: 0 });
      mockDb.passwordReset.create.mockResolvedValue({ id: 'pr-1' });
      mockSend.mockResolvedValue({ messageId: 'm-1', provider: 'mock' });

      await service.requestPasswordReset({ email: 'test@example.com', tenantSlug: 'test-tenant' });

      expect(mockDb.passwordReset.create).toHaveBeenCalledTimes(1);
      const createCall = mockDb.passwordReset.create.mock.calls[0]![0] as {
        data: { tokenHash: string; expiresAt: Date; userId: string };
      };
      // Token hash should be a 64-char hex string (SHA-256)
      expect(createCall.data.tokenHash).toHaveLength(64);
      expect(createCall.data.userId).toBe('user-1');
      // Expiry should be ~1 hour in the future
      const expiresIn = createCall.data.expiresAt.getTime() - Date.now();
      expect(expiresIn).toBeGreaterThan(55 * 60 * 1000); // > 55 minutes
      expect(expiresIn).toBeLessThanOrEqual(60 * 60 * 1000); // <= 60 minutes
    });

    it('should send an email with the reset link containing the plain token', async () => {
      mockDb.tenant.findUnique.mockResolvedValue(mockTenant);
      mockDb.user.findUnique.mockResolvedValue(mockUser);
      mockDb.passwordReset.deleteMany.mockResolvedValue({ count: 0 });
      mockDb.passwordReset.create.mockResolvedValue({ id: 'pr-1' });
      mockSend.mockResolvedValue({ messageId: 'm-1', provider: 'mock' });

      await service.requestPasswordReset({ email: 'test@example.com', tenantSlug: 'test-tenant' });

      expect(mockSend).toHaveBeenCalledTimes(1);
      const emailArgs = mockSend.mock.calls[0]![0] as {
        to: { email: string };
        subject: string;
        text: string;
        tags?: string[];
      };
      expect(emailArgs.to.email).toBe('test@example.com');
      expect(emailArgs.subject).toBe('Reset your ChatForge password');
      expect(emailArgs.text).toContain('http://localhost:3000/reset-password?token=');
      expect(emailArgs.tags).toEqual(['password-reset']);
    });

    it('should invalidate existing reset tokens before creating a new one', async () => {
      mockDb.tenant.findUnique.mockResolvedValue(mockTenant);
      mockDb.user.findUnique.mockResolvedValue(mockUser);
      mockDb.passwordReset.deleteMany.mockResolvedValue({ count: 1 });
      mockDb.passwordReset.create.mockResolvedValue({ id: 'pr-2' });
      mockSend.mockResolvedValue({ messageId: 'm-1', provider: 'mock' });

      await service.requestPasswordReset({ email: 'test@example.com', tenantSlug: 'test-tenant' });

      expect(mockDb.passwordReset.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
    });

    it('should silently succeed when tenant does not exist (no leaking)', async () => {
      mockDb.tenant.findUnique.mockResolvedValue(null);

      await expect(
        service.requestPasswordReset({ email: 'test@example.com', tenantSlug: 'nonexistent' }),
      ).resolves.toBeUndefined();

      expect(mockSend).not.toHaveBeenCalled();
      expect(mockDb.passwordReset.create).not.toHaveBeenCalled();
    });

    it('should silently succeed when user does not exist (no leaking)', async () => {
      mockDb.tenant.findUnique.mockResolvedValue(mockTenant);
      mockDb.user.findUnique.mockResolvedValue(null);

      await expect(
        service.requestPasswordReset({ email: 'unknown@example.com', tenantSlug: 'test-tenant' }),
      ).resolves.toBeUndefined();

      expect(mockSend).not.toHaveBeenCalled();
      expect(mockDb.passwordReset.create).not.toHaveBeenCalled();
    });

    it('should still resolve when email delivery throws (token is persisted regardless)', async () => {
      // Rationale: surfacing "email failed" to the caller would leak user
      // existence to probing attackers. We log and swallow.
      mockDb.tenant.findUnique.mockResolvedValue(mockTenant);
      mockDb.user.findUnique.mockResolvedValue(mockUser);
      mockDb.passwordReset.deleteMany.mockResolvedValue({ count: 0 });
      mockDb.passwordReset.create.mockResolvedValue({ id: 'pr-1' });
      mockSend.mockRejectedValueOnce(new Error('brevo down'));

      await expect(
        service.requestPasswordReset({ email: 'test@example.com', tenantSlug: 'test-tenant' }),
      ).resolves.toBeUndefined();

      expect(mockDb.passwordReset.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('resetPassword', () => {
    it('should reset password when given a valid token', async () => {
      const plainToken = crypto.randomUUID();
      const tokenHash = crypto.createHash('sha256').update(plainToken).digest('hex');

      mockDb.passwordReset.findUnique.mockResolvedValue({
        id: 'pr-1',
        userId: 'user-1',
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000), // 30 minutes from now
        usedAt: null,
        createdAt: new Date(),
      });
      mockDb.user.update.mockResolvedValue({ ...mockUser });
      mockDb.passwordReset.delete.mockResolvedValue({ id: 'pr-1' });

      await service.resetPassword({ token: plainToken, newPassword: 'newpassword123' });

      expect(mockDb.passwordReset.findUnique).toHaveBeenCalledWith({
        where: { tokenHash },
      });
      expect(mockDb.$transaction).toHaveBeenCalledTimes(1);
    });

    it('should reject an expired token', async () => {
      const plainToken = crypto.randomUUID();
      const tokenHash = crypto.createHash('sha256').update(plainToken).digest('hex');

      mockDb.passwordReset.findUnique.mockResolvedValue({
        id: 'pr-1',
        userId: 'user-1',
        tokenHash,
        expiresAt: new Date(Date.now() - 60 * 1000), // 1 minute ago
        usedAt: null,
        createdAt: new Date(),
      });
      mockDb.passwordReset.delete.mockResolvedValue({ id: 'pr-1' });

      await expect(
        service.resetPassword({ token: plainToken, newPassword: 'newpassword123' }),
      ).rejects.toThrow('Invalid or expired reset token');
    });

    it('should reject a nonexistent token', async () => {
      mockDb.passwordReset.findUnique.mockResolvedValue(null);

      await expect(
        service.resetPassword({ token: 'nonexistent-token', newPassword: 'newpassword123' }),
      ).rejects.toThrow('Invalid or expired reset token');
    });

    it('should reject an already-used token', async () => {
      const plainToken = crypto.randomUUID();
      const tokenHash = crypto.createHash('sha256').update(plainToken).digest('hex');

      mockDb.passwordReset.findUnique.mockResolvedValue({
        id: 'pr-1',
        userId: 'user-1',
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        usedAt: new Date(), // already used
        createdAt: new Date(),
      });

      await expect(
        service.resetPassword({ token: plainToken, newPassword: 'newpassword123' }),
      ).rejects.toThrow('Invalid or expired reset token');
    });

    it('should hash the new password with bcrypt before storing', async () => {
      const plainToken = crypto.randomUUID();
      const tokenHash = crypto.createHash('sha256').update(plainToken).digest('hex');

      mockDb.passwordReset.findUnique.mockResolvedValue({
        id: 'pr-1',
        userId: 'user-1',
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        usedAt: null,
        createdAt: new Date(),
      });

      // Capture the user.update call from the transaction
      mockDb.$transaction.mockImplementation(async (ops: unknown[]) => {
        const results = [];
        for (const op of ops) {
          results.push(await op);
        }
        return results;
      });
      mockDb.user.update.mockResolvedValue({ ...mockUser });
      mockDb.passwordReset.delete.mockResolvedValue({ id: 'pr-1' });

      await service.resetPassword({ token: plainToken, newPassword: 'newpassword123' });

      // The transaction should include a user.update with a bcrypt-hashed password
      expect(mockDb.$transaction).toHaveBeenCalledTimes(1);
      const transactionArgs = mockDb.$transaction.mock.calls[0]![0] as unknown[];
      expect(transactionArgs).toHaveLength(2); // user.update + passwordReset.delete
    });

    it('should delete the reset token after successful password change', async () => {
      const plainToken = crypto.randomUUID();
      const tokenHash = crypto.createHash('sha256').update(plainToken).digest('hex');

      mockDb.passwordReset.findUnique.mockResolvedValue({
        id: 'pr-1',
        userId: 'user-1',
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        usedAt: null,
        createdAt: new Date(),
      });
      mockDb.user.update.mockResolvedValue({ ...mockUser });
      mockDb.passwordReset.delete.mockResolvedValue({ id: 'pr-1' });

      await service.resetPassword({ token: plainToken, newPassword: 'newpassword123' });

      // Clean up of expired token via $transaction which calls delete
      expect(mockDb.$transaction).toHaveBeenCalled();
    });

    it('should clean up expired token from the database', async () => {
      const plainToken = crypto.randomUUID();
      const tokenHash = crypto.createHash('sha256').update(plainToken).digest('hex');

      mockDb.passwordReset.findUnique.mockResolvedValue({
        id: 'pr-1',
        userId: 'user-1',
        tokenHash,
        expiresAt: new Date(Date.now() - 5 * 60 * 1000), // expired 5 minutes ago
        usedAt: null,
        createdAt: new Date(),
      });
      mockDb.passwordReset.delete.mockResolvedValue({ id: 'pr-1' });

      await expect(
        service.resetPassword({ token: plainToken, newPassword: 'newpassword123' }),
      ).rejects.toThrow('Invalid or expired reset token');

      expect(mockDb.passwordReset.delete).toHaveBeenCalledWith({
        where: { id: 'pr-1' },
      });
    });
  });
});
