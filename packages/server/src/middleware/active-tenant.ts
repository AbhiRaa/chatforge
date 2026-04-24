import type { RequestHandler } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { getDatabase } from '../config/database.js';
import { getAuthUser } from '../lib/request-context.js';

/**
 * Rejects dashboard/admin requests when the caller's tenant has been
 * soft-deleted (tenant.deletedAt is set). Mount AFTER requireAuth.
 *
 * Soft-deleted tenants enter a 7-day grace period during which only the
 * tenant owner may hit the restoration endpoints to undo the delete. Every
 * other request — regardless of role — returns 404 (not 403 or 410) so we
 * don't leak the existence of soft-deleted tenants to unauthorized callers.
 *
 * The owner can also keep their session alive via auth endpoints, which are
 * mounted outside admin/tenant routers and naturally bypass this guard.
 *
 * Usage:
 *   router.use(requireAuth);
 *   router.post('/workspace/restore', requireOwnerOrAbove, handler);  // before guard
 *   router.use(requireActiveTenant);                                   // guard here
 *   router.get('/dashboard', handler);                                 // guarded
 */
export const requireActiveTenant: RequestHandler = async (req, res, next) => {
  try {
    const auth = getAuthUser(req);
    const tenant = await getDatabase().tenant.findUnique({
      where: { id: auth.tenantId },
      select: { id: true, deletedAt: true },
    });

    if (!tenant || tenant.deletedAt) {
      res.status(HTTP_STATUS.NOT_FOUND).json({ error: 'Tenant not found' });
      return;
    }

    next();
  } catch (err) {
    next(err);
  }
};
