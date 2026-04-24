import crypto from 'node:crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { AuthService } from '../auth.service.js';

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

const mockDb = {
  tenant: {
    findUnique: vi.fn(),
  },
  user: {
    findUnique: vi.fn(),
    create: vi.fn(),
    count: vi.fn(),
    update: vi.fn(),
  },
  refreshToken: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
  $transaction: vi.fn((ops: unknown[]) => Promise.all(ops)),
};

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => mockDb,
}));

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    JWT_SECRET: 'test-jwt-secret-at-least-16-chars',
    JWT_EXPIRES_IN: '15m',
    REFRESH_TOKEN_EXPIRES_IN: '30d',
  }),
}));

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(() => {
    service = new AuthService();
    vi.clearAllMocks();
  });

  describe('login', () => {
    it('should return tokens on valid credentials', async () => {
      const hashedPassword = await bcrypt.hash('password123', 10);
      mockDb.tenant.findUnique.mockResolvedValue(mockTenant);
      mockDb.user.findUnique.mockResolvedValue({ ...mockUser, password: hashedPassword });
      mockDb.refreshToken.create.mockResolvedValue({ id: 'rt-1' });

      const result = await service.login({
        email: 'test@example.com',
        password: 'password123',
        tenantSlug: 'test-tenant',
      });

      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
      expect(result.user.email).toBe('test@example.com');

      const decoded = jwt.verify(result.accessToken, 'test-jwt-secret-at-least-16-chars') as Record<string, unknown>;
      expect(decoded.userId).toBe('user-1');
      expect(decoded.tenantId).toBe('tenant-1');
    });

    it('should throw on invalid tenant', async () => {
      mockDb.tenant.findUnique.mockResolvedValue(null);

      await expect(
        service.login({
          email: 'test@example.com',
          password: 'password123',
          tenantSlug: 'nonexistent',
        }),
      ).rejects.toThrow('Invalid credentials');
    });

    it('should throw on wrong password', async () => {
      const hashedPassword = await bcrypt.hash('password123', 10);
      mockDb.tenant.findUnique.mockResolvedValue(mockTenant);
      mockDb.user.findUnique.mockResolvedValue({ ...mockUser, password: hashedPassword });

      await expect(
        service.login({
          email: 'test@example.com',
          password: 'wrongpassword',
          tenantSlug: 'test-tenant',
        }),
      ).rejects.toThrow('Invalid credentials');
    });

    it('should throw on nonexistent user', async () => {
      mockDb.tenant.findUnique.mockResolvedValue(mockTenant);
      mockDb.user.findUnique.mockResolvedValue(null);

      await expect(
        service.login({
          email: 'nouser@example.com',
          password: 'password123',
          tenantSlug: 'test-tenant',
        }),
      ).rejects.toThrow('Invalid credentials');
    });
  });

  describe('register', () => {
    it('should create user and return tokens', async () => {
      mockDb.tenant.findUnique.mockResolvedValue(mockTenant);
      mockDb.user.findUnique.mockResolvedValue(null);
      mockDb.user.count.mockResolvedValue(0);
      mockDb.user.create.mockResolvedValue(mockUser);
      mockDb.refreshToken.create.mockResolvedValue({ id: 'rt-1' });

      const result = await service.register({
        email: 'new@example.com',
        password: 'password123',
        name: 'New User',
        tenantSlug: 'test-tenant',
      });

      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
      expect(mockDb.user.create).toHaveBeenCalled();

      const createCall = mockDb.user.create.mock.calls[0]![0] as { data: { role: string } };
      expect(createCall.data.role).toBe('owner'); // first user gets owner role
    });

    it('should reject duplicate email in same tenant', async () => {
      mockDb.tenant.findUnique.mockResolvedValue(mockTenant);
      mockDb.user.findUnique.mockResolvedValue(mockUser);

      await expect(
        service.register({
          email: 'test@example.com',
          password: 'password123',
          name: 'Duplicate',
          tenantSlug: 'test-tenant',
        }),
      ).rejects.toThrow('Email already registered');
    });

    it('should assign member role to non-first users', async () => {
      mockDb.tenant.findUnique.mockResolvedValue(mockTenant);
      mockDb.user.findUnique.mockResolvedValue(null);
      mockDb.user.count.mockResolvedValue(3);
      mockDb.user.create.mockResolvedValue({ ...mockUser, role: 'member' });
      mockDb.refreshToken.create.mockResolvedValue({ id: 'rt-1' });

      await service.register({
        email: 'new@example.com',
        password: 'password123',
        name: 'New User',
        tenantSlug: 'test-tenant',
      });

      const createCall = mockDb.user.create.mock.calls[0]![0] as { data: { role: string } };
      expect(createCall.data.role).toBe('member');
    });
  });

  describe('refreshToken', () => {
    it('should rotate refresh tokens via hash lookup', async () => {
      const rawToken = 'abc123refreshtoken';
      const hash = crypto.createHash('sha256').update(rawToken).digest('hex');

      mockDb.refreshToken.findFirst.mockResolvedValue({
        id: 'rt-1',
        token: 'placeholder',
        tokenHash: hash,
        userId: 'user-1',
        expiresAt: new Date(Date.now() + 86400000),
        user: mockUser,
      });
      mockDb.refreshToken.delete.mockResolvedValue({});
      mockDb.refreshToken.create.mockResolvedValue({ id: 'rt-2' });

      const result = await service.refreshToken({ refreshToken: rawToken });

      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
      expect(mockDb.refreshToken.findFirst).toHaveBeenCalledWith({
        where: { tokenHash: hash },
        include: { user: true },
      });
      expect(mockDb.refreshToken.delete).toHaveBeenCalledWith({ where: { id: 'rt-1' } });
    });

    it('should fall back to legacy token lookup when hash not found', async () => {
      mockDb.refreshToken.findFirst.mockResolvedValue(null);
      mockDb.refreshToken.findUnique.mockResolvedValue({
        id: 'rt-1',
        token: 'legacy-refresh-token',
        tokenHash: null,
        userId: 'user-1',
        expiresAt: new Date(Date.now() + 86400000),
        user: mockUser,
      });
      mockDb.refreshToken.delete.mockResolvedValue({});
      mockDb.refreshToken.create.mockResolvedValue({ id: 'rt-2' });

      const result = await service.refreshToken({ refreshToken: 'legacy-refresh-token' });

      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
      expect(mockDb.refreshToken.findFirst).toHaveBeenCalled();
      expect(mockDb.refreshToken.findUnique).toHaveBeenCalledWith({
        where: { token: 'legacy-refresh-token' },
        include: { user: true },
      });
    });

    it('should reject expired refresh tokens', async () => {
      const rawToken = 'expired-token';
      const hash = crypto.createHash('sha256').update(rawToken).digest('hex');

      mockDb.refreshToken.findFirst.mockResolvedValue({
        id: 'rt-1',
        token: 'placeholder',
        tokenHash: hash,
        userId: 'user-1',
        expiresAt: new Date(Date.now() - 86400000),
        user: mockUser,
      });
      mockDb.refreshToken.delete.mockResolvedValue({});

      await expect(
        service.refreshToken({ refreshToken: rawToken }),
      ).rejects.toThrow('Invalid or expired refresh token');
    });

    it('should reject nonexistent refresh tokens', async () => {
      mockDb.refreshToken.findFirst.mockResolvedValue(null);
      mockDb.refreshToken.findUnique.mockResolvedValue(null);

      await expect(
        service.refreshToken({ refreshToken: 'nonexistent' }),
      ).rejects.toThrow('Invalid or expired refresh token');
    });

    it('should store tokenHash when generating tokens', async () => {
      const hashedPassword = await bcrypt.hash('password123', 10);
      mockDb.tenant.findUnique.mockResolvedValue(mockTenant);
      mockDb.user.findUnique.mockResolvedValue({ ...mockUser, password: hashedPassword });
      mockDb.refreshToken.create.mockResolvedValue({ id: 'rt-1' });

      const result = await service.login({
        email: 'test@example.com',
        password: 'password123',
        tenantSlug: 'test-tenant',
      });

      const createCall = mockDb.refreshToken.create.mock.calls[0]![0] as {
        data: { token: string; tokenHash: string };
      };
      expect(createCall.data.tokenHash).toBeDefined();
      expect(createCall.data.tokenHash).toHaveLength(64); // SHA-256 hex digest
      // tokenHash should be the hash of the returned refreshToken
      const expectedHash = crypto.createHash('sha256').update(result.refreshToken).digest('hex');
      expect(createCall.data.tokenHash).toBe(expectedHash);
      // token field should be a placeholder (not the actual refresh token)
      expect(createCall.data.token).not.toBe(result.refreshToken);
    });
  });

  describe('changePassword', () => {
    it('updates the hash and revokes all refresh tokens on success', async () => {
      const hashedCurrent = await bcrypt.hash('current-pw', 10);
      mockDb.user.findUnique.mockResolvedValue({ id: 'user-1', password: hashedCurrent });
      mockDb.user.update.mockResolvedValue({});
      mockDb.refreshToken.deleteMany.mockResolvedValue({ count: 2 });

      await service.changePassword('user-1', {
        currentPassword: 'current-pw',
        newPassword: 'new-strong-pw',
      });

      expect(mockDb.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1' },
          data: expect.objectContaining({ password: expect.any(String) }),
        }),
      );
      const updatedHash = (mockDb.user.update.mock.calls[0]![0] as { data: { password: string } })
        .data.password;
      expect(await bcrypt.compare('new-strong-pw', updatedHash)).toBe(true);
      expect(mockDb.refreshToken.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
    });

    it('rejects when the current password is wrong', async () => {
      const hashedCurrent = await bcrypt.hash('actual-pw', 10);
      mockDb.user.findUnique.mockResolvedValue({ id: 'user-1', password: hashedCurrent });

      await expect(
        service.changePassword('user-1', {
          currentPassword: 'guess-pw',
          newPassword: 'new-strong-pw',
        }),
      ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_PASSWORD' });

      expect(mockDb.user.update).not.toHaveBeenCalled();
      expect(mockDb.refreshToken.deleteMany).not.toHaveBeenCalled();
    });

    it('rejects when the user no longer exists', async () => {
      mockDb.user.findUnique.mockResolvedValue(null);

      await expect(
        service.changePassword('missing-user', {
          currentPassword: 'x',
          newPassword: 'new-strong-pw',
        }),
      ).rejects.toMatchObject({ statusCode: 404, code: 'USER_NOT_FOUND' });
    });

    it('rejects when the new password is identical to the current one', async () => {
      const hashedCurrent = await bcrypt.hash('same-pw', 10);
      mockDb.user.findUnique.mockResolvedValue({ id: 'user-1', password: hashedCurrent });

      await expect(
        service.changePassword('user-1', {
          currentPassword: 'same-pw',
          newPassword: 'same-pw',
        }),
      ).rejects.toMatchObject({ statusCode: 400, code: 'SAME_AS_CURRENT' });

      expect(mockDb.user.update).not.toHaveBeenCalled();
      expect(mockDb.refreshToken.deleteMany).not.toHaveBeenCalled();
    });
  });
});
