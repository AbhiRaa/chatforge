import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';

const mockFindUnique = vi.fn();
const mockApiKeyUpdate = vi.fn();
const mockRedisGet = vi.fn();
const mockRedisSet = vi.fn();

vi.mock('../../config/database.js', () => ({
  getDatabase: () => ({
    apiKey: {
      findUnique: mockFindUnique,
      update: mockApiKeyUpdate,
    },
  }),
}));

vi.mock('../../config/redis.js', () => ({
  getRedis: () => ({
    get: mockRedisGet,
    set: mockRedisSet,
  }),
}));

vi.mock('@chatforge/core', () => ({
  HTTP_STATUS: { UNAUTHORIZED: 401 },
}));

import { resolveTenant } from '../tenant-resolver.js';

function createMockReqRes(apiKey?: string) {
  const req = {
    headers: apiKey ? { 'x-api-key': apiKey } : {},
  } as unknown as Request;

  const res = {
    locals: {} as Record<string, unknown>,
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;

  const next = vi.fn() as NextFunction;

  return { req, res, next };
}

describe('resolveTenant', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRedisGet.mockResolvedValue(null);
    mockRedisSet.mockResolvedValue('OK');
    mockApiKeyUpdate.mockResolvedValue({});
  });

  it('returns 401 when no API key header is provided', async () => {
    const { req, res, next } = createMockReqRes();

    await resolveTenant(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'API key required' });
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 when API key hash is not found in ApiKey table', async () => {
    mockFindUnique.mockResolvedValue(null);

    const { req, res, next } = createMockReqRes('pk_invalid_key');

    await resolveTenant(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid API key' });
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 when API key is revoked', async () => {
    mockFindUnique.mockResolvedValue({
      id: 'key-1',
      tenantId: 'tenant-1',
      type: 'publishable',
      revokedAt: new Date(),
      tenant: { id: 'tenant-1', name: 'Test' },
    });

    const { req, res, next } = createMockReqRes('pk_revoked_key');

    await resolveTenant(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid API key' });
  });

  it('resolves tenant from ApiKey table and caches in Redis', async () => {
    const tenant = { id: 'tenant-1', name: 'Test Store' };
    mockFindUnique.mockResolvedValue({
      id: 'key-1',
      tenantId: 'tenant-1',
      type: 'publishable',
      revokedAt: null,
      tenant,
    });

    const { req, res, next } = createMockReqRes('pk_valid_key');

    await resolveTenant(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.locals.tenantId).toBe('tenant-1');
    expect(res.locals.tenant).toEqual(tenant);
    expect(res.locals.keyType).toBe('publishable');

    // Verify Redis cache was set with 5-minute TTL
    expect(mockRedisSet).toHaveBeenCalledWith(
      expect.stringContaining('tenant:keyhash:'),
      expect.stringContaining('"tenantId":"tenant-1"'),
      'EX',
      300,
    );
  });

  it('returns cached tenant from Redis without hitting database', async () => {
    const cachedData = {
      tenantId: 'tenant-cached',
      tenant: { id: 'tenant-cached', name: 'Cached Store' },
      keyType: 'secret',
    };
    mockRedisGet.mockResolvedValue(JSON.stringify(cachedData));

    const { req, res, next } = createMockReqRes('pk_cached_key');

    await resolveTenant(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.locals.tenantId).toBe('tenant-cached');
    expect(res.locals.tenant).toEqual({ id: 'tenant-cached', name: 'Cached Store' });
    expect(res.locals.keyType).toBe('secret');

    // Database should NOT have been called
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it('does not fall back to legacy plaintext lookup', async () => {
    // Even with a cf_ key, the middleware should not try legacy tenant lookup
    mockFindUnique.mockResolvedValue(null);

    const { req, res, next } = createMockReqRes('cf_legacy_key');

    await resolveTenant(req, res, next);

    // Should return 401, not fall back
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('fires-and-forgets lastUsedAt update on successful lookup', async () => {
    const tenant = { id: 'tenant-1', name: 'Test' };
    mockFindUnique.mockResolvedValue({
      id: 'key-1',
      tenantId: 'tenant-1',
      type: 'publishable',
      revokedAt: null,
      tenant,
    });
    mockApiKeyUpdate.mockResolvedValue({});

    const { req, res, next } = createMockReqRes('pk_test_key');

    await resolveTenant(req, res, next);

    expect(mockApiKeyUpdate).toHaveBeenCalledWith({
      where: { id: 'key-1' },
      data: { lastUsedAt: expect.any(Date) },
    });
  });

  it('passes errors to next()', async () => {
    const error = new Error('DB connection failed');
    mockRedisGet.mockRejectedValue(error);

    const { req, res, next } = createMockReqRes('pk_error_key');

    await resolveTenant(req, res, next);

    expect(next).toHaveBeenCalledWith(error);
  });
});
