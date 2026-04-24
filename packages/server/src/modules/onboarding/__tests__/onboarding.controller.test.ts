import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const mockOnboard = vi.fn();
const mockListByTenant = vi.fn();
const mockApiKeyCreate = vi.fn();
const mockApiKeyRevoke = vi.fn();
const mockApiKeyRotate = vi.fn();

vi.mock('../onboarding.service.js', () => ({
  OnboardingService: vi.fn().mockImplementation(() => ({
    onboard: mockOnboard,
  })),
}));

vi.mock('../../api-key/api-key.service.js', () => ({
  ApiKeyService: vi.fn().mockImplementation(() => ({
    listByTenant: mockListByTenant,
    create: mockApiKeyCreate,
    revoke: mockApiKeyRevoke,
    rotate: mockApiKeyRotate,
  })),
}));

import { OnboardingController } from '../onboarding.controller.js';
import { OnboardingService } from '../onboarding.service.js';
import { ApiKeyService } from '../../api-key/api-key.service.js';

function createMockReq(
  overrides: { body?: Record<string, unknown>; params?: Record<string, string>; user?: { userId: string; tenantId: string; role: string } } = {},
): Partial<Request> {
  return {
    body: overrides.body ?? {},
    params: overrides.params ?? {},
    user: overrides.user ?? { userId: 'user-1', tenantId: '550e8400-e29b-41d4-a716-446655440000', role: 'owner' },
  } as Partial<Request>;
}

function createMockRes(): Partial<Response> {
  const res: Partial<Response> = {
    status: vi.fn().mockReturnThis() as unknown as Response['status'],
    json: vi.fn().mockReturnThis() as unknown as Response['json'],
  };
  return res;
}

describe('OnboardingController', () => {
  let controller: OnboardingController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new OnboardingController(
      new OnboardingService() as unknown as InstanceType<typeof OnboardingService>,
      new ApiKeyService() as unknown as InstanceType<typeof ApiKeyService>,
    );
  });

  describe('onboard', () => {
    it('should return 201 with onboarding result', async () => {
      const result = {
        tenant: { id: 'tenant-new', name: 'New Store' },
        publishableKey: 'pk_test',
        secretKey: 'sk_test',
        embedScript: '<script>...</script>',
      };
      mockOnboard.mockResolvedValue(result);

      const req = createMockReq({
        body: {
          name: 'New Store',
          slug: 'new-store',
          adminEmail: 'admin@test.com',
          adminName: 'Admin User',
        },
      });
      const res = createMockRes();

      await controller.onboard(req as Request, res as Response);

      expect(mockOnboard).toHaveBeenCalledWith({
        name: 'New Store',
        slug: 'new-store',
        platform: 'CUSTOM',
        adminEmail: 'admin@test.com',
        adminName: 'Admin User',
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith(result);
    });

    it('should throw ZodError on invalid slug', async () => {
      const req = createMockReq({
        body: {
          name: 'Test',
          slug: 'INVALID SLUG',
          adminEmail: 'admin@test.com',
          adminName: 'Admin',
        },
      });
      const res = createMockRes();

      await expect(controller.onboard(req as Request, res as Response)).rejects.toThrow();
    });

    it('should throw ZodError on invalid email', async () => {
      const req = createMockReq({
        body: {
          name: 'Test',
          slug: 'test',
          adminEmail: 'not-an-email',
          adminName: 'Admin',
        },
      });
      const res = createMockRes();

      await expect(controller.onboard(req as Request, res as Response)).rejects.toThrow();
    });
  });

  describe('listApiKeys', () => {
    it('should return 200 with api keys for tenant', async () => {
      const keys = [
        { id: 'key-1', type: 'publishable', keyPrefix: 'pk_abc' },
        { id: 'key-2', type: 'secret', keyPrefix: 'sk_def' },
      ];
      mockListByTenant.mockResolvedValue(keys);

      const req = createMockReq();
      const res = createMockRes();

      await controller.listApiKeys(req as Request, res as Response);

      expect(mockListByTenant).toHaveBeenCalledWith('550e8400-e29b-41d4-a716-446655440000');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(keys);
    });
  });

  describe('createApiKey', () => {
    it('should return 201 with new api key details', async () => {
      const apiKeyResult = {
        key: {
          id: 'key-new',
          type: 'publishable',
          keyPrefix: 'pk_new',
          label: 'Production Key',
          allowedOrigins: [],
          expiresAt: null,
        },
        plaintext: 'pk_full_key_here',
      };
      mockApiKeyCreate.mockResolvedValue(apiKeyResult);

      const req = createMockReq({
        body: { type: 'publishable', label: 'Production Key' },
      });
      const res = createMockRes();

      await controller.createApiKey(req as Request, res as Response);

      expect(mockApiKeyCreate).toHaveBeenCalledWith({
        tenantId: '550e8400-e29b-41d4-a716-446655440000',
        type: 'publishable',
        label: 'Production Key',
        allowedOrigins: [],
        expiry: 'never',
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        id: 'key-new',
        type: 'publishable',
        keyPrefix: 'pk_new',
        label: 'Production Key',
        allowedOrigins: [],
        expiresAt: null,
        key: 'pk_full_key_here',
      });
    });

    it('passes through allowedOrigins and expiry when provided', async () => {
      const apiKeyResult = {
        key: {
          id: 'key-2',
          type: 'publishable',
          keyPrefix: 'pk_two',
          label: 'Acme Prod',
          allowedOrigins: ['https://acme.com'],
          expiresAt: new Date('2099-01-01'),
        },
        plaintext: 'pk_full',
      };
      mockApiKeyCreate.mockResolvedValue(apiKeyResult);

      const req = createMockReq({
        body: {
          type: 'publishable',
          label: 'Acme Prod',
          allowedOrigins: ['https://acme.com'],
          expiry: '90d',
        },
      });
      const res = createMockRes();

      await controller.createApiKey(req as Request, res as Response);

      expect(mockApiKeyCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          allowedOrigins: ['https://acme.com'],
          expiry: '90d',
        }),
      );
    });
  });

  describe('revokeApiKey', () => {
    it('should return 200 with revocation message', async () => {
      mockApiKeyRevoke.mockResolvedValue(undefined);

      const req = createMockReq({
        params: { id: '550e8400-e29b-41d4-a716-446655440000' },
      });
      const res = createMockRes();

      await controller.revokeApiKey(req as Request, res as Response);

      expect(mockApiKeyRevoke).toHaveBeenCalledWith('550e8400-e29b-41d4-a716-446655440000', '550e8400-e29b-41d4-a716-446655440000');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: 'API key revoked' });
    });

    it('should throw ZodError on invalid UUID', async () => {
      const req = createMockReq({
        params: { id: 'not-a-uuid' },
      });
      const res = createMockRes();

      await expect(controller.revokeApiKey(req as Request, res as Response)).rejects.toThrow();
    });
  });

  describe('rotateApiKey', () => {
    it('should return 200 with rotated key details', async () => {
      const rotateResult = {
        key: {
          id: 'key-rotated',
          type: 'secret',
          keyPrefix: 'sk_rot',
          label: 'My Key',
        },
        plaintext: 'sk_full_rotated_key',
      };
      mockApiKeyRotate.mockResolvedValue(rotateResult);

      const req = createMockReq({
        params: { id: '550e8400-e29b-41d4-a716-446655440000' },
      });
      const res = createMockRes();

      await controller.rotateApiKey(req as Request, res as Response);

      expect(mockApiKeyRotate).toHaveBeenCalledWith('550e8400-e29b-41d4-a716-446655440000', '550e8400-e29b-41d4-a716-446655440000');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        id: 'key-rotated',
        type: 'secret',
        keyPrefix: 'sk_rot',
        label: 'My Key',
        key: 'sk_full_rotated_key',
      });
    });

    it('should throw ZodError on invalid UUID', async () => {
      const req = createMockReq({
        params: { id: 'bad-uuid' },
      });
      const res = createMockRes();

      await expect(controller.rotateApiKey(req as Request, res as Response)).rejects.toThrow();
    });
  });
});
