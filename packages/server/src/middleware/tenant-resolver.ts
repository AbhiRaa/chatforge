import type { RequestHandler } from 'express';
import { getDatabase } from '../config/database.js';
import { HTTP_STATUS } from '@chatforge/core';

export const resolveTenant: RequestHandler = async (req, res, next) => {
  try {
    const apiKey = req.headers['x-api-key'];

    if (!apiKey || typeof apiKey !== 'string') {
      res.status(HTTP_STATUS.UNAUTHORIZED).json({ error: 'API key required' });
      return;
    }

    const prisma = getDatabase();
    const tenant = await prisma.tenant.findUnique({ where: { apiKey } });

    if (!tenant) {
      res.status(HTTP_STATUS.UNAUTHORIZED).json({ error: 'Invalid API key' });
      return;
    }

    res.locals.tenantId = tenant.id;
    res.locals.tenant = tenant;

    next();
  } catch (err) {
    next(err);
  }
};
