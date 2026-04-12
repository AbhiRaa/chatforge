import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';
import { HTTP_STATUS } from '@chatforge/core';

const mockEval = vi.fn();

vi.mock('../../../config/redis.js', () => ({
  getRedis: () => ({
    eval: mockEval,
  }),
}));

vi.mock('../auth.service.js', () => ({
  AuthService: vi.fn().mockImplementation(() => ({
    login: vi.fn().mockResolvedValue(undefined),
    register: vi.fn().mockResolvedValue(undefined),
    refreshToken: vi.fn().mockResolvedValue(undefined),
  })),
}));

vi.mock('../auth.controller.js', () => ({
  AuthController: vi.fn().mockImplementation(() => ({
    login: vi.fn().mockResolvedValue(undefined),
    register: vi.fn().mockResolvedValue(undefined),
    refreshToken: vi.fn().mockResolvedValue(undefined),
  })),
}));

import { createAuthRouter } from '../auth.router.js';

function createMockReq(path: string, ip = '127.0.0.1'): Partial<Request> {
  return {
    method: 'POST',
    url: path,
    path,
    ip,
    body: {},
    headers: {},
    get: vi.fn() as Request['get'],
  } as Partial<Request>;
}

function createMockRes(): Partial<Response> & { locals: Record<string, unknown>; statusCode?: number; body?: unknown } {
  const headers: Record<string, string> = {};
  const res: Partial<Response> & { locals: Record<string, unknown>; statusCode?: number; body?: unknown } = {
    locals: {},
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
  (res as Record<string, unknown>)._headers = headers;
  return res;
}

describe('Auth Rate Limiting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should apply rate limiter with limit of 5 to login route', async () => {
    // Simulate exceeding 5 req limit
    mockEval.mockResolvedValue([6, 30]);

    const router = createAuthRouter();
    // Extract the login route handlers (rate limiter is the second handler, index 1 from 0-based)
    const loginRoute = (router as unknown as { stack: Array<{ route?: { path: string; stack: Array<{ handle: Function }> } }> }).stack
      .find((layer) => layer.route?.path === '/login');

    expect(loginRoute).toBeDefined();

    // The rate limiter is the first middleware in the route stack
    const rateLimitHandler = loginRoute!.route!.stack[0]!.handle;

    const req = createMockReq('/login');
    const res = createMockRes();
    const next = vi.fn();

    await rateLimitHandler(req as Request, res as Response, next as NextFunction);

    expect(res.statusCode).toBe(HTTP_STATUS.TOO_MANY_REQUESTS);
    expect(res.body).toEqual({ error: 'Rate limit exceeded' });
    expect(next).not.toHaveBeenCalled();
  });

  it('should allow requests under the login rate limit', async () => {
    mockEval.mockResolvedValue([3, 55]);

    const router = createAuthRouter();
    const loginRoute = (router as unknown as { stack: Array<{ route?: { path: string; stack: Array<{ handle: Function }> } }> }).stack
      .find((layer) => layer.route?.path === '/login');

    const rateLimitHandler = loginRoute!.route!.stack[0]!.handle;

    const req = createMockReq('/login');
    const res = createMockRes();
    const next = vi.fn();

    await rateLimitHandler(req as Request, res as Response, next as NextFunction);

    const headers = (res as Record<string, unknown>)._headers as Record<string, string>;
    expect(headers['X-RateLimit-Limit']).toBe('5');
    expect(next).toHaveBeenCalled();
  });

  it('should apply rate limiter with limit of 5 to register route', async () => {
    mockEval.mockResolvedValue([6, 30]);

    const router = createAuthRouter();
    const registerRoute = (router as unknown as { stack: Array<{ route?: { path: string; stack: Array<{ handle: Function }> } }> }).stack
      .find((layer) => layer.route?.path === '/register');

    const rateLimitHandler = registerRoute!.route!.stack[0]!.handle;

    const req = createMockReq('/register');
    const res = createMockRes();
    const next = vi.fn();

    await rateLimitHandler(req as Request, res as Response, next as NextFunction);

    expect(res.statusCode).toBe(HTTP_STATUS.TOO_MANY_REQUESTS);
  });

  it('should apply a higher rate limit of 10 to refresh route', async () => {
    // 6 requests is over login limit (5) but under refresh limit (10)
    mockEval.mockResolvedValue([6, 55]);

    const router = createAuthRouter();
    const refreshRoute = (router as unknown as { stack: Array<{ route?: { path: string; stack: Array<{ handle: Function }> } }> }).stack
      .find((layer) => layer.route?.path === '/refresh');

    const rateLimitHandler = refreshRoute!.route!.stack[0]!.handle;

    const req = createMockReq('/refresh');
    const res = createMockRes();
    const next = vi.fn();

    await rateLimitHandler(req as Request, res as Response, next as NextFunction);

    const headers = (res as Record<string, unknown>)._headers as Record<string, string>;
    expect(headers['X-RateLimit-Limit']).toBe('10');
    expect(next).toHaveBeenCalled();
  });

  it('should return 429 when refresh rate limit exceeded', async () => {
    mockEval.mockResolvedValue([11, 30]);

    const router = createAuthRouter();
    const refreshRoute = (router as unknown as { stack: Array<{ route?: { path: string; stack: Array<{ handle: Function }> } }> }).stack
      .find((layer) => layer.route?.path === '/refresh');

    const rateLimitHandler = refreshRoute!.route!.stack[0]!.handle;

    const req = createMockReq('/refresh');
    const res = createMockRes();
    const next = vi.fn();

    await rateLimitHandler(req as Request, res as Response, next as NextFunction);

    expect(res.statusCode).toBe(HTTP_STATUS.TOO_MANY_REQUESTS);
  });
});
