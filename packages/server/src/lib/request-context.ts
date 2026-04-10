import type { Request, Response } from 'express';
import type { JwtPayload } from '../modules/auth/auth.service.js';
import { AppError } from './errors.js';

/** Extract the authenticated user from the request. Throws 401 if not authenticated. */
export function getAuthUser(req: Request): JwtPayload {
  if (!req.user) {
    throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
  }
  return req.user;
}

/** Extract the tenant ID from response locals. Throws 401 if tenant context is missing. */
export function getTenantId(res: Response): string {
  const tenantId = res.locals.tenantId;
  if (typeof tenantId !== 'string') {
    throw new AppError('Tenant context required', 401, 'TENANT_REQUIRED');
  }
  return tenantId;
}
