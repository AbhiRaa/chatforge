import { describe, it, expect } from 'vitest';
import type { Request, Response } from 'express';
import { getAuthUser, getTenantId } from '../request-context.js';
import { AppError } from '../errors.js';

describe('getAuthUser', () => {
  it('returns user when present on request', () => {
    const user = { userId: 'u1', tenantId: 't1', role: 'admin' };
    const req = { user } as unknown as Request;

    expect(getAuthUser(req)).toBe(user);
  });

  it('throws 401 AppError when user is undefined', () => {
    const req = {} as unknown as Request;

    expect(() => getAuthUser(req)).toThrow(AppError);
    try {
      getAuthUser(req);
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      const appErr = err as AppError;
      expect(appErr.statusCode).toBe(401);
      expect(appErr.code).toBe('UNAUTHORIZED');
      expect(appErr.message).toBe('Authentication required');
    }
  });
});

describe('getTenantId', () => {
  it('returns tenantId when present as string in res.locals', () => {
    const res = { locals: { tenantId: 'tenant-123' } } as unknown as Response;

    expect(getTenantId(res)).toBe('tenant-123');
  });

  it('throws 401 AppError when tenantId is missing', () => {
    const res = { locals: {} } as unknown as Response;

    expect(() => getTenantId(res)).toThrow(AppError);
    try {
      getTenantId(res);
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      const appErr = err as AppError;
      expect(appErr.statusCode).toBe(401);
      expect(appErr.code).toBe('TENANT_REQUIRED');
    }
  });

  it('throws 401 AppError when tenantId is not a string', () => {
    const res = { locals: { tenantId: 42 } } as unknown as Response;

    expect(() => getTenantId(res)).toThrow(AppError);
  });
});
