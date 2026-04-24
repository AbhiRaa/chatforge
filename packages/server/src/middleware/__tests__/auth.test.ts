import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';

vi.mock('../../config/env.js', () => ({
  parseEnv: () => ({
    JWT_SECRET: 'test-jwt-secret-at-least-16-chars',
  }),
}));

import jwt from 'jsonwebtoken';
import {
  requireAuth,
  requireRole,
  requireOwnerOrAbove,
  requireAdminOrAbove,
  requireMemberOrAbove,
  requireViewerOrAbove,
} from '../auth.js';

function createMockReq(authHeader?: string, user?: { userId: string; tenantId: string; role: string }): Request {
  const req = {
    headers: {} as Record<string, string>,
    user: user,
  } as unknown as Request;

  if (authHeader) {
    req.headers.authorization = authHeader;
  }

  return req;
}

function createMockRes(): Response {
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    locals: {} as Record<string, unknown>,
  } as unknown as Response;
  return res;
}

describe('requireAuth', () => {
  let next: NextFunction;

  beforeEach(() => {
    vi.clearAllMocks();
    next = vi.fn();
  });

  it('should return 401 when no authorization header is provided', () => {
    const req = createMockReq();
    const res = createMockRes();

    requireAuth(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Access token required' });
    expect(next).not.toHaveBeenCalled();
  });

  it('should return 401 when authorization header does not start with Bearer', () => {
    const req = createMockReq('Basic sometoken');
    const res = createMockRes();

    requireAuth(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Access token required' });
    expect(next).not.toHaveBeenCalled();
  });

  it('should return 401 when token is invalid', () => {
    const req = createMockReq('Bearer invalid.token.here');
    const res = createMockRes();

    requireAuth(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid or expired token' });
    expect(next).not.toHaveBeenCalled();
  });

  it('should set req.user and call next() when token is valid', () => {
    const payload = { userId: 'user-1', tenantId: 'tenant-1', role: 'owner' };
    const token = jwt.sign(payload, 'test-jwt-secret-at-least-16-chars');
    const req = createMockReq(`Bearer ${token}`);
    const res = createMockRes();

    requireAuth(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(req.user).toBeDefined();
    expect(req.user!.userId).toBe('user-1');
    expect(req.user!.tenantId).toBe('tenant-1');
    expect(req.user!.role).toBe('owner');
  });

  it('should return 401 when token is expired', () => {
    const payload = { userId: 'user-1', tenantId: 'tenant-1', role: 'owner' };
    const token = jwt.sign(payload, 'test-jwt-secret-at-least-16-chars', { expiresIn: '-1s' });
    const req = createMockReq(`Bearer ${token}`);
    const res = createMockRes();

    requireAuth(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid or expired token' });
    expect(next).not.toHaveBeenCalled();
  });
});

describe('requireRole', () => {
  let next: NextFunction;

  beforeEach(() => {
    vi.clearAllMocks();
    next = vi.fn();
  });

  it('should return 401 when req.user is not set', () => {
    const req = createMockReq();
    const res = createMockRes();
    const middleware = requireRole('owner');

    middleware(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Authentication required' });
    expect(next).not.toHaveBeenCalled();
  });

  it('should return 403 when user role is not in allowed roles', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'member' });
    const res = createMockRes();
    const middleware = requireRole('owner', 'admin');

    middleware(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: 'Insufficient permissions' });
    expect(next).not.toHaveBeenCalled();
  });

  it('should call next() when user role is in allowed roles', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'admin' });
    const res = createMockRes();
    const middleware = requireRole('owner', 'admin');

    middleware(req, res, next);

    expect(next).toHaveBeenCalled();
  });
});

describe('requireOwnerOrAbove', () => {
  let next: NextFunction;

  beforeEach(() => {
    vi.clearAllMocks();
    next = vi.fn();
  });

  it('should allow owner role', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'owner' });
    const res = createMockRes();

    requireOwnerOrAbove(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('should reject admin role', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'admin' });
    const res = createMockRes();

    requireOwnerOrAbove(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('should reject member role', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'member' });
    const res = createMockRes();

    requireOwnerOrAbove(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
  });
});

describe('requireAdminOrAbove', () => {
  let next: NextFunction;

  beforeEach(() => {
    vi.clearAllMocks();
    next = vi.fn();
  });

  it('should allow owner role', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'owner' });
    const res = createMockRes();

    requireAdminOrAbove(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('should allow admin role', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'admin' });
    const res = createMockRes();

    requireAdminOrAbove(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('should reject member role', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'member' });
    const res = createMockRes();

    requireAdminOrAbove(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('should reject viewer role', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'viewer' });
    const res = createMockRes();

    requireAdminOrAbove(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
  });
});

describe('requireViewerOrAbove', () => {
  let next: NextFunction;

  beforeEach(() => {
    vi.clearAllMocks();
    next = vi.fn();
  });

  it('should allow owner role', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'owner' });
    const res = createMockRes();

    requireViewerOrAbove(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('should allow admin role', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'admin' });
    const res = createMockRes();

    requireViewerOrAbove(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('should allow viewer role', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'viewer' });
    const res = createMockRes();

    requireViewerOrAbove(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('should allow member role', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'member' });
    const res = createMockRes();

    requireViewerOrAbove(req, res, next);

    expect(next).toHaveBeenCalled();
  });
});

describe('requireMemberOrAbove', () => {
  let next: NextFunction;

  beforeEach(() => {
    vi.clearAllMocks();
    next = vi.fn();
  });

  it('should allow owner role', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'owner' });
    const res = createMockRes();

    requireMemberOrAbove(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('should allow admin role', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'admin' });
    const res = createMockRes();

    requireMemberOrAbove(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('should allow member role', () => {
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'member' });
    const res = createMockRes();

    requireMemberOrAbove(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('should reject viewer role', () => {
    // viewer is read-only; member is the lowest tier that can mutate.
    const req = createMockReq(undefined, { userId: 'user-1', tenantId: 'tenant-1', role: 'viewer' });
    const res = createMockRes();

    requireMemberOrAbove(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('should return 401 when req.user is not set', () => {
    const req = createMockReq();
    const res = createMockRes();

    requireMemberOrAbove(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
});
