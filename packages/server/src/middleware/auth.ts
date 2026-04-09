import type { RequestHandler } from 'express';
import { HTTP_STATUS } from '@chatforge/core';

export const requireAuth: RequestHandler = (_req, res, _next) => {
  // TODO: implement JWT verification
  res.status(HTTP_STATUS.UNAUTHORIZED).json({ error: 'Not implemented' });
};
