import crypto from 'node:crypto';
import type { RequestHandler } from 'express';
import { getDatabase } from '../config/database.js';
import { getRedis } from '../config/redis.js';
import { HTTP_STATUS } from '@chatforge/core';
import { originMatches } from '../modules/api-key/origin-matcher.js';

interface CachedApiKey {
  tenantId: string;
  tenant: unknown;
  keyType: string;
  keyId: string;
  allowedOrigins: string[];
  expiresAt: string | null;
}

export const resolveTenant: RequestHandler = async (req, res, next) => {
  try {
    const apiKey = req.headers['x-api-key'];

    if (!apiKey || typeof apiKey !== 'string') {
      res.status(HTTP_STATUS.UNAUTHORIZED).json({ error: 'API key required' });
      return;
    }

    const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');
    const cacheKey = `tenant:keyhash:${keyHash}`;

    const redis = getRedis();
    const cached = await redis.get(cacheKey);

    let data: CachedApiKey | null = cached ? (JSON.parse(cached) as CachedApiKey) : null;
    let keyId: string | null = null;

    if (!data) {
      const prisma = getDatabase();
      const apiKeyRecord = await prisma.apiKey.findUnique({
        where: { keyHash },
        include: { tenant: true },
      });

      if (!apiKeyRecord || apiKeyRecord.revokedAt) {
        res.status(HTTP_STATUS.UNAUTHORIZED).json({ error: 'Invalid API key' });
        return;
      }

      keyId = apiKeyRecord.id;
      data = {
        tenantId: apiKeyRecord.tenantId,
        tenant: apiKeyRecord.tenant,
        keyType: apiKeyRecord.type,
        keyId: apiKeyRecord.id,
        allowedOrigins: apiKeyRecord.allowedOrigins ?? [],
        expiresAt: apiKeyRecord.expiresAt ? apiKeyRecord.expiresAt.toISOString() : null,
      };

      // Cache for 5min. Expiry is baked in as a timestamp; we re-check below.
      await redis.set(cacheKey, JSON.stringify(data), 'EX', 300);
    } else {
      keyId = data.keyId;
    }

    // --- Expiry check ---
    if (data.expiresAt) {
      const expires = new Date(data.expiresAt);
      if (!Number.isNaN(expires.getTime()) && expires.getTime() <= Date.now()) {
        res
          .status(HTTP_STATUS.UNAUTHORIZED)
          .json({ error: 'API key expired', code: 'API_KEY_EXPIRED' });
        return;
      }
    }

    // --- Origin check (only for publishable keys; secret keys are S2S and
    // origin header isn't a meaningful guard) ---
    if (data.keyType === 'publishable' && data.allowedOrigins.length > 0) {
      const origin =
        typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
      if (!originMatches(origin, data.allowedOrigins)) {
        res
          .status(HTTP_STATUS.UNAUTHORIZED)
          .json({ error: 'Origin not allowed for this API key', code: 'ORIGIN_NOT_ALLOWED' });
        return;
      }
    }

    res.locals.tenantId = data.tenantId;
    res.locals.tenant = data.tenant;
    res.locals.keyType = data.keyType;

    // Fire-and-forget lastUsedAt update
    if (keyId) {
      getDatabase()
        .apiKey.update({ where: { id: keyId }, data: { lastUsedAt: new Date() } })
        .catch(() => {});
    }

    next();
  } catch (err) {
    next(err);
  }
};
