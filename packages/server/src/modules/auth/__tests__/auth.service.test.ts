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
  },
  refreshToken: {
    findUnique: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
  },
};

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => mockDb,
}));

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    JWT_SECRET: 'test-jwt-secret-at-least-16-chars',
    JWT_EXPIRES_IN: '7d',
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
    it('should rotate refresh tokens', async () => {
      mockDb.refreshToken.findUnique.mockResolvedValue({
        id: 'rt-1',
        token: 'old-refresh-token',
        userId: 'user-1',
        expiresAt: new Date(Date.now() + 86400000),
        user: mockUser,
      });
      mockDb.refreshToken.delete.mockResolvedValue({});
      mockDb.refreshToken.create.mockResolvedValue({ id: 'rt-2' });

      const result = await service.refreshToken({ refreshToken: 'old-refresh-token' });

      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
      expect(mockDb.refreshToken.delete).toHaveBeenCalledWith({ where: { id: 'rt-1' } });
    });

    it('should reject expired refresh tokens', async () => {
      mockDb.refreshToken.findUnique.mockResolvedValue({
        id: 'rt-1',
        token: 'expired-token',
        userId: 'user-1',
        expiresAt: new Date(Date.now() - 86400000),
        user: mockUser,
      });
      mockDb.refreshToken.delete.mockResolvedValue({});

      await expect(
        service.refreshToken({ refreshToken: 'expired-token' }),
      ).rejects.toThrow('Invalid or expired refresh token');
    });

    it('should reject nonexistent refresh tokens', async () => {
      mockDb.refreshToken.findUnique.mockResolvedValue(null);

      await expect(
        service.refreshToken({ refreshToken: 'nonexistent' }),
      ).rejects.toThrow('Invalid or expired refresh token');
    });
  });
});
