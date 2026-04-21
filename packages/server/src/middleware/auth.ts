import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { HTTP_STATUS } from '@chatforge/core';
import { parseEnv } from '../config/env.js';
import type { JwtPayload } from '../modules/auth/auth.service.js';

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

export const requireAuth: RequestHandler = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith('Bearer ')) {
    res.status(HTTP_STATUS.UNAUTHORIZED).json({ error: 'Access token required' });
    return;
  }

  const token = authHeader.slice(7);

  try {
    const env = parseEnv();
    const payload = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
    req.user = payload;
    if (!res.locals.tenantId && payload.tenantId) {
      res.locals.tenantId = payload.tenantId;
    }
    next();
  } catch {
    res.status(HTTP_STATUS.UNAUTHORIZED).json({ error: 'Invalid or expired token' });
  }
};

export const requireRole = (...roles: string[]): RequestHandler => {
  return (req, res, next) => {
    if (!req.user) {
      res.status(HTTP_STATUS.UNAUTHORIZED).json({ error: 'Authentication required' });
      return;
    }

    if (!roles.includes(req.user.role)) {
      res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Insufficient permissions' });
      return;
    }

    next();
  };
};

export const requireOwnerOrAbove: RequestHandler = requireRole('owner');
export const requireAdminOrAbove: RequestHandler = requireRole('owner', 'admin');
// viewer is read-only: allow on GET endpoints alongside admin+owner, reject on
// writes. Writes must still carry requireAdminOrAbove or higher.
export const requireViewerOrAbove: RequestHandler = requireRole('owner', 'admin', 'viewer');
