import type { RequestHandler } from 'express';
import { HTTP_STATUS } from '@chatforge/core';

export const requireSecretKey: RequestHandler = (_req, res, next) => {
  if (res.locals.keyType !== 'secret') {
    res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Secret key required' });
    return;
  }
  next();
};
