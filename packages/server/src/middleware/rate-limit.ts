import type { RequestHandler } from 'express';
import { getRedis } from '../config/redis.js';
import { HTTP_STATUS } from '@chatforge/core';

export function createRateLimiter(windowMs: number, maxRequests: number): RequestHandler {
  const windowSeconds = Math.ceil(windowMs / 1000);

  return async (req, res, next) => {
    try {
      const redis = getRedis();
      const tenantId = res.locals.tenantId as string | undefined;
      const clientIp = req.ip || 'unknown';
      const key = `ratelimit:${tenantId ?? 'global'}:${clientIp}`;

      const luaScript = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('TTL', KEYS[1])
return {count, ttl}
`;

      const [count, ttl] = await redis.eval(luaScript, 1, key, windowSeconds) as [number, number];
      const resetTimestamp = Math.ceil(Date.now() / 1000) + (ttl > 0 ? ttl : windowSeconds);
      const remaining = Math.max(0, maxRequests - count);

      res.set('X-RateLimit-Limit', String(maxRequests));
      res.set('X-RateLimit-Remaining', String(remaining));
      res.set('X-RateLimit-Reset', String(resetTimestamp));

      if (count > maxRequests) {
        res.status(HTTP_STATUS.TOO_MANY_REQUESTS).json({ error: 'Rate limit exceeded' });
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
