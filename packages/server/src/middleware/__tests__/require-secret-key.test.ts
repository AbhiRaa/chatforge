import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';

import { requireSecretKey } from '../require-secret-key.js';

function createMockRes(keyType?: string): Response {
  const res = {
    locals: {} as Record<string, unknown>,
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;

  if (keyType) {
    res.locals['keyType'] = keyType;
  }

  return res;
}

describe('requireSecretKey', () => {
  let req: Request;
  let next: NextFunction;

  beforeEach(() => {
    vi.clearAllMocks();
    req = {} as Request;
    next = vi.fn();
  });

  it('should call next() when keyType is secret', () => {
    const res = createMockRes('secret');

    requireSecretKey(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('should return 403 when keyType is publishable', () => {
    const res = createMockRes('publishable');

    requireSecretKey(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: 'Secret key required' });
    expect(next).not.toHaveBeenCalled();
  });

  it('should return 403 when keyType is not set', () => {
    const res = createMockRes();

    requireSecretKey(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: 'Secret key required' });
    expect(next).not.toHaveBeenCalled();
  });
});
