import crypto from 'node:crypto';
import type { RequestHandler } from 'express';
import { getDatabase } from '../config/database.js';
import { getRedis } from '../config/redis.js';
import { HTTP_STATUS } from '@chatforge/core';

export const resolveTenant: RequestHandler = async (req, res, next) => {
  try {
    const apiKey = req.headers['x-api-key'];

    if (!apiKey || typeof apiKey !== 'string') {
      res.status(HTTP_STATUS.UNAUTHORIZED).json({ error: 'API key required' });
      return;
    }

    const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');
    const cacheKey = `tenant:keyhash:${keyHash}`;

    // Check Redis cache first
    const redis = getRedis();
    const cached = await redis.get(cacheKey);
    if (cached) {
      const data = JSON.parse(cached);
      res.locals.tenantId = data.tenantId;
      res.locals.tenant = data.tenant;
      res.locals.keyType = data.keyType;
      next();
      return;
    }

    const prisma = getDatabase();

    const apiKeyRecord = await prisma.apiKey.findUnique({
      where: { keyHash },
      include: { tenant: true },
    });

    if (!apiKeyRecord || apiKeyRecord.revokedAt) {
      res.status(HTTP_STATUS.UNAUTHORIZED).json({ error: 'Invalid API key' });
      return;
    }

    res.locals.tenantId = apiKeyRecord.tenantId;
    res.locals.tenant = apiKeyRecord.tenant;
    res.locals.keyType = apiKeyRecord.type;

    // Cache in Redis with 5-minute TTL
    await redis.set(
      cacheKey,
      JSON.stringify({
        tenantId: apiKeyRecord.tenantId,
        tenant: apiKeyRecord.tenant,
        keyType: apiKeyRecord.type,
      }),
      'EX',
      300,
    );

    // Fire-and-forget lastUsedAt update
    prisma.apiKey
      .update({ where: { id: apiKeyRecord.id }, data: { lastUsedAt: new Date() } })
      .catch(() => {});

    next();
  } catch (err) {
    next(err);
  }
};
