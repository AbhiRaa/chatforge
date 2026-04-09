import type { RequestHandler } from 'express';

export function createRateLimiter(_windowMs: number, _maxRequests: number): RequestHandler {
  // TODO: implement Redis-backed rate limiter
  return (_req, _res, next) => {
    next();
  };
}
