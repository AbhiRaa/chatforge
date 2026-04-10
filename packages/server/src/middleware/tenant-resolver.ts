import crypto from 'node:crypto';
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
    const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');

    // Try new ApiKey table first
    const apiKeyRecord = await prisma.apiKey.findUnique({
      where: { keyHash },
      include: { tenant: true },
    });

    if (apiKeyRecord && !apiKeyRecord.revokedAt) {
      res.locals.tenantId = apiKeyRecord.tenantId;
      res.locals.tenant = apiKeyRecord.tenant;
      res.locals.keyType = apiKeyRecord.type;

      // Fire-and-forget lastUsedAt update
      prisma.apiKey
        .update({ where: { id: apiKeyRecord.id }, data: { lastUsedAt: new Date() } })
        .catch(() => {});

      next();
      return;
    }

    // Fall back to legacy Tenant.apiKey for backward compatibility
    const tenant = await prisma.tenant.findUnique({ where: { apiKey } });

    if (!tenant) {
      res.status(HTTP_STATUS.UNAUTHORIZED).json({ error: 'Invalid API key' });
      return;
    }

    res.locals.tenantId = tenant.id;
    res.locals.tenant = tenant;
    res.locals.keyType = 'publishable';

    next();
  } catch (err) {
    next(err);
  }
};
