import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const mockLogin = vi.fn();
const mockRegister = vi.fn();
const mockRefreshToken = vi.fn();

vi.mock('../auth.service.js', () => ({
  AuthService: vi.fn().mockImplementation(() => ({
    login: mockLogin,
    register: mockRegister,
    refreshToken: mockRefreshToken,
  })),
}));

import { AuthController } from '../auth.controller.js';
import { AuthService } from '../auth.service.js';

function createMockReq(body: Record<string, unknown> = {}): Partial<Request> {
  return { body } as Partial<Request>;
}

function createMockRes(): Partial<Response> {
  const res: Partial<Response> = {
    status: vi.fn().mockReturnThis() as unknown as Response['status'],
    json: vi.fn().mockReturnThis() as unknown as Response['json'],
  };
  return res;
}

describe('AuthController', () => {
  let controller: AuthController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new AuthController(new AuthService() as unknown as InstanceType<typeof AuthService>);
  });

  describe('login', () => {
    it('should return 200 with tokens on valid login', async () => {
      const tokens = { accessToken: 'at', refreshToken: 'rt', user: { email: 'test@test.com' } };
      mockLogin.mockResolvedValue(tokens);

      const req = createMockReq({
        email: 'test@test.com',
        password: 'password123',
        tenantSlug: 'test-tenant',
      });
      const res = createMockRes();

      await controller.login(req as Request, res as Response);

      expect(mockLogin).toHaveBeenCalledWith({
        email: 'test@test.com',
        password: 'password123',
        tenantSlug: 'test-tenant',
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(tokens);
    });

    it('should throw ZodError on invalid email', async () => {
      const req = createMockReq({
        email: 'not-an-email',
        password: 'password123',
        tenantSlug: 'test',
      });
      const res = createMockRes();

      await expect(controller.login(req as Request, res as Response)).rejects.toThrow();
    });

    it('should throw ZodError when password is empty', async () => {
      const req = createMockReq({
        email: 'test@test.com',
        password: '',
        tenantSlug: 'test',
      });
      const res = createMockRes();

      await expect(controller.login(req as Request, res as Response)).rejects.toThrow();
    });

    it('should accept any non-empty password at login so legacy/short-password accounts can still sign in', async () => {
      const tokens = { accessToken: 'at', refreshToken: 'rt', user: { email: 'legacy@test.com' } };
      mockLogin.mockResolvedValue(tokens);

      const req = createMockReq({
        email: 'legacy@test.com',
        password: 'short',
        tenantSlug: 'test-tenant',
      });
      const res = createMockRes();

      await controller.login(req as Request, res as Response);

      expect(mockLogin).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('should throw ZodError when tenantSlug is missing', async () => {
      const req = createMockReq({
        email: 'test@test.com',
        password: 'password123',
      });
      const res = createMockRes();

      await expect(controller.login(req as Request, res as Response)).rejects.toThrow();
    });
  });

  describe('register', () => {
    const STRONG_PASSWORD = 'StrongPass1!aa';

    it('should return 201 with tokens on valid registration', async () => {
      const result = { accessToken: 'at', refreshToken: 'rt', user: { email: 'new@test.com' } };
      mockRegister.mockResolvedValue(result);

      const req = createMockReq({
        email: 'new@test.com',
        password: STRONG_PASSWORD,
        name: 'New User',
        tenantSlug: 'test-tenant',
      });
      const res = createMockRes();

      await controller.register(req as Request, res as Response);

      expect(mockRegister).toHaveBeenCalledWith({
        email: 'new@test.com',
        password: STRONG_PASSWORD,
        name: 'New User',
        tenantSlug: 'test-tenant',
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith(result);
    });

    it('should throw ZodError when password is under 12 chars', async () => {
      const req = createMockReq({
        email: 'new@test.com',
        password: 'Short1!',
        name: 'New User',
        tenantSlug: 'test-tenant',
      });
      const res = createMockRes();

      await expect(controller.register(req as Request, res as Response)).rejects.toThrow();
    });

    it('should throw ZodError when password lacks a symbol', async () => {
      const req = createMockReq({
        email: 'new@test.com',
        password: 'NoSymbolsHere1',
        name: 'New User',
        tenantSlug: 'test-tenant',
      });
      const res = createMockRes();

      await expect(controller.register(req as Request, res as Response)).rejects.toThrow();
    });

    it('should throw ZodError when password lacks an uppercase letter', async () => {
      const req = createMockReq({
        email: 'new@test.com',
        password: 'nouppercase1!',
        name: 'New User',
        tenantSlug: 'test-tenant',
      });
      const res = createMockRes();

      await expect(controller.register(req as Request, res as Response)).rejects.toThrow();
    });

    it('should throw ZodError when name is missing', async () => {
      const req = createMockReq({
        email: 'new@test.com',
        password: STRONG_PASSWORD,
        tenantSlug: 'test-tenant',
      });
      const res = createMockRes();

      await expect(controller.register(req as Request, res as Response)).rejects.toThrow();
    });
  });

  describe('refreshToken', () => {
    it('should return 200 with new tokens on valid refresh', async () => {
      const result = { accessToken: 'new-at', refreshToken: 'new-rt' };
      mockRefreshToken.mockResolvedValue(result);

      const req = createMockReq({ refreshToken: 'existing-rt' });
      const res = createMockRes();

      await controller.refreshToken(req as Request, res as Response);

      expect(mockRefreshToken).toHaveBeenCalledWith({ refreshToken: 'existing-rt' });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(result);
    });

    it('should throw ZodError when refreshToken is empty', async () => {
      const req = createMockReq({ refreshToken: '' });
      const res = createMockRes();

      await expect(controller.refreshToken(req as Request, res as Response)).rejects.toThrow();
    });

    it('should throw ZodError when refreshToken is missing', async () => {
      const req = createMockReq({});
      const res = createMockRes();

      await expect(controller.refreshToken(req as Request, res as Response)).rejects.toThrow();
    });
  });
});
