import type { RequestHandler } from 'express';
import { HTTP_STATUS } from '@chatforge/core';

export const resolveTenant: RequestHandler = (_req, res, _next) => {
  // TODO: resolve tenant from subdomain, header, or API key
  res.status(HTTP_STATUS.BAD_REQUEST).json({ error: 'Tenant resolution not implemented' });
};
