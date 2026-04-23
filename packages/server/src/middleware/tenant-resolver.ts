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
  tenantDeletedAt: string | null;
}

export const resolveTenant: RequestHandler = async (req, res, next) => {
  try {
    // Header-first so the normal widget/admin paths keep their existing
    // auth contract. Query-param fallback exists specifically for the
    // persistent SSE endpoint (EventSource in browsers cannot set custom
    // headers) — other callers should keep sending the header.
    const headerKey = req.headers['x-api-key'];
    // Optional chaining so the middleware tolerates request shapes that
    // omit `query` (mock-test shapes; real Express always populates it).
    const queryKey = req.query?.['key'];
    const apiKey =
      typeof headerKey === 'string'
        ? headerKey
        : typeof queryKey === 'string'
          ? queryKey
          : null;

    if (!apiKey) {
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
      const tenantRow = apiKeyRecord.tenant as unknown as { deletedAt: Date | null };
      data = {
        tenantId: apiKeyRecord.tenantId,
        tenant: apiKeyRecord.tenant,
        keyType: apiKeyRecord.type,
        keyId: apiKeyRecord.id,
        allowedOrigins: apiKeyRecord.allowedOrigins ?? [],
        expiresAt: apiKeyRecord.expiresAt ? apiKeyRecord.expiresAt.toISOString() : null,
        tenantDeletedAt: tenantRow.deletedAt ? tenantRow.deletedAt.toISOString() : null,
      };

      // Cache for 5min. Expiry and deletedAt are baked in as timestamps; we
      // re-check both below. Cache is also explicitly invalidated when a
      // tenant is soft-deleted (see TenantService.softDelete).
      await redis.set(cacheKey, JSON.stringify(data), 'EX', 300);
    } else {
      keyId = data.keyId;
    }

    // --- Soft-delete guard: widget/chat paths never see deleted tenants ---
    // 404 (not 403/410) to avoid leaking tenant existence. Bot appears offline
    // to visitors — exactly the intended behavior while the 7-day grace
    // period ticks down.
    if (data.tenantDeletedAt) {
      res.status(HTTP_STATUS.NOT_FOUND).json({ error: 'Tenant not found' });
      return;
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
