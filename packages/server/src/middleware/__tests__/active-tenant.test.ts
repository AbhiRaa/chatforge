import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';

const mockTenantFindUnique = vi.fn();

vi.mock('../../config/database.js', () => ({
  getDatabase: () => ({
    tenant: { findUnique: mockTenantFindUnique },
  }),
}));

vi.mock('@chatforge/core', () => ({
  HTTP_STATUS: { NOT_FOUND: 404 },
}));

import { requireActiveTenant } from '../active-tenant.js';

function createCtx(role: string = 'owner') {
  const req = {
    user: { tenantId: 'tenant-1', userId: 'user-1', email: 'a@b.c', role },
  } as unknown as Request;
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
  const next = vi.fn() as NextFunction;
  return { req, res, next };
}

describe('requireActiveTenant', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calls next() when tenant is active (deletedAt null)', async () => {
    mockTenantFindUnique.mockResolvedValueOnce({ id: 'tenant-1', deletedAt: null });
    const { req, res, next } = createCtx();
    await requireActiveTenant(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('returns 404 when tenant is soft-deleted', async () => {
    mockTenantFindUnique.mockResolvedValueOnce({
      id: 'tenant-1',
      deletedAt: new Date(),
    });
    const { req, res, next } = createCtx();
    await requireActiveTenant(req, res, next);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Tenant not found' });
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 404 when tenant does not exist', async () => {
    mockTenantFindUnique.mockResolvedValueOnce(null);
    const { req, res, next } = createCtx();
    await requireActiveTenant(req, res, next);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(next).not.toHaveBeenCalled();
  });

  it('does not distinguish role — soft-deleted tenant returns 404 for owner too', async () => {
    // The restoration-path allowance lives at the route-ordering layer
    // (restoration endpoints are declared BEFORE this guard is mounted), so
    // by the time this guard runs, any request on a soft-deleted tenant —
    // regardless of role — is treated as not-found.
    mockTenantFindUnique.mockResolvedValueOnce({
      id: 'tenant-1',
      deletedAt: new Date(),
    });
    const { req, res, next } = createCtx('owner');
    await requireActiveTenant(req, res, next);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(next).not.toHaveBeenCalled();
  });

  it('forwards exceptions to next(err)', async () => {
    const boom = new Error('db exploded');
    mockTenantFindUnique.mockRejectedValueOnce(boom);
    const { req, res, next } = createCtx();
    await requireActiveTenant(req, res, next);
    expect(next).toHaveBeenCalledWith(boom);
  });
});
