import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';
import { HTTP_STATUS } from '@chatforge/core';

const mockEval = vi.fn();

vi.mock('../../config/redis.js', () => ({
  getRedis: () => ({
    eval: mockEval,
  }),
}));

import { createRateLimiter } from '../rate-limit.js';

function createMockReq(ip = '127.0.0.1'): Partial<Request> {
  return { ip };
}

function createMockRes(): Partial<Response> & { locals: Record<string, unknown>; statusCode?: number; body?: unknown } {
  const headers: Record<string, string> = {};
  const res: Partial<Response> & { locals: Record<string, unknown>; statusCode?: number; body?: unknown } = {
    locals: { tenantId: 'tenant-1' },
    set: vi.fn(((key: string, value: string) => {
      headers[key] = value;
      return res as Response;
    }) as Response['set']),
    status: vi.fn((code: number) => {
      res.statusCode = code;
      return res as Response;
    }),
    json: vi.fn((body: unknown) => {
      res.body = body;
      return res as Response;
    }),
    getHeader: ((key: string) => headers[key]) as Response['getHeader'],
  };
  // Expose headers for assertions
  (res as Record<string, unknown>)._headers = headers;
  return res;
}

describe('createRateLimiter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should call redis.eval with Lua script for atomic INCR+EXPIRE+TTL', async () => {
    mockEval.mockResolvedValue([1, 60]);

    const limiter = createRateLimiter(60000, 100);
    const req = createMockReq();
    const res = createMockRes();
    const next = vi.fn();

    await limiter(req as Request, res as Response, next as NextFunction);

    expect(mockEval).toHaveBeenCalledTimes(1);
    const [script, numKeys, key, windowSeconds] = mockEval.mock.calls[0]!;
    expect(script).toContain('INCR');
    expect(script).toContain('EXPIRE');
    expect(script).toContain('TTL');
    expect(numKeys).toBe(1);
    expect(key).toContain('ratelimit:tenant-1:127.0.0.1');
    expect(windowSeconds).toBe(60);
    expect(next).toHaveBeenCalled();
  });

  it('should set rate limit response headers', async () => {
    mockEval.mockResolvedValue([5, 55]);

    const limiter = createRateLimiter(60000, 100);
    const req = createMockReq();
    const res = createMockRes();
    const next = vi.fn();

    await limiter(req as Request, res as Response, next as NextFunction);

    expect(res.set).toHaveBeenCalledWith('X-RateLimit-Limit', '100');
    expect(res.set).toHaveBeenCalledWith('X-RateLimit-Remaining', '95');
    expect(next).toHaveBeenCalled();
  });

  it('should return 429 when rate limit exceeded', async () => {
    mockEval.mockResolvedValue([101, 30]);

    const limiter = createRateLimiter(60000, 100);
    const req = createMockReq();
    const res = createMockRes();
    const next = vi.fn();

    await limiter(req as Request, res as Response, next as NextFunction);

    expect(res.status).toHaveBeenCalledWith(HTTP_STATUS.TOO_MANY_REQUESTS);
    expect(res.json).toHaveBeenCalledWith({ error: 'Rate limit exceeded' });
    expect(next).not.toHaveBeenCalled();
  });

  it('should call next with error when redis fails', async () => {
    const redisError = new Error('Redis connection failed');
    mockEval.mockRejectedValue(redisError);

    const limiter = createRateLimiter(60000, 100);
    const req = createMockReq();
    const res = createMockRes();
    const next = vi.fn();

    await limiter(req as Request, res as Response, next as NextFunction);

    expect(next).toHaveBeenCalledWith(redisError);
  });

  it('should use different Redis keys for different tenants (tenant isolation)', async () => {
    mockEval.mockResolvedValue([1, 60]);

    const limiter = createRateLimiter(60000, 100);
    const ip = '192.168.1.1';

    // Tenant A request
    const reqA = createMockReq(ip);
    const resA = createMockRes();
    resA.locals.tenantId = 'tenant-a';
    const nextA = vi.fn();
    await limiter(reqA as Request, resA as Response, nextA as NextFunction);

    // Tenant B request (same IP)
    const reqB = createMockReq(ip);
    const resB = createMockRes();
    resB.locals.tenantId = 'tenant-b';
    const nextB = vi.fn();
    await limiter(reqB as Request, resB as Response, nextB as NextFunction);

    const keyA = mockEval.mock.calls[0]![2] as string;
    const keyB = mockEval.mock.calls[1]![2] as string;

    expect(keyA).toBe(`ratelimit:tenant-a:${ip}`);
    expect(keyB).toBe(`ratelimit:tenant-b:${ip}`);
    expect(keyA).not.toBe(keyB);
  });

  it('should include both tenantId and IP in the rate limit key', async () => {
    mockEval.mockResolvedValue([1, 60]);

    const limiter = createRateLimiter(60000, 100);
    const req = createMockReq('10.0.0.1');
    const res = createMockRes();
    res.locals.tenantId = 'my-tenant';
    const next = vi.fn();

    await limiter(req as Request, res as Response, next as NextFunction);

    const key = mockEval.mock.calls[0]![2] as string;
    expect(key).toBe('ratelimit:my-tenant:10.0.0.1');
    expect(key).toContain('my-tenant');
    expect(key).toContain('10.0.0.1');
  });

  it('should fall back to global bucket when tenantId is absent', async () => {
    mockEval.mockResolvedValue([1, 60]);

    const limiter = createRateLimiter(60000, 100);
    const req = createMockReq('10.0.0.1');
    const res = createMockRes();
    res.locals.tenantId = undefined;
    const next = vi.fn();

    await limiter(req as Request, res as Response, next as NextFunction);

    const key = mockEval.mock.calls[0]![2] as string;
    expect(key).toBe('ratelimit:global:10.0.0.1');
  });
});
