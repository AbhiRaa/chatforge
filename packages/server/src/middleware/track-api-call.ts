import type { Request, RequestHandler } from 'express';
import pino from 'pino';
import { UsageService } from '../modules/usage/usage.service.js';

const logger = pino({ name: 'track-api-call' });

// Lazy singleton — defer the constructor call until the first request so
// import-time side effects don't run when the module is imported by tests
// that mock UsageService.
let usageService: UsageService | null = null;
function getUsageService(): UsageService {
  if (!usageService) usageService = new UsageService();
  return usageService;
}

/**
 * Dashboard polls these GET endpoints on an interval. Counting them would
 * inflate apiCalls by hundreds of self-referential hits per open browser
 * tab per hour, producing bogus "3000 API calls" numbers for tenants that
 * only had two actual chats. Skip them.
 *
 * Match is exact-path-or-prefixed-by-`/`. `/api/admin/schedulers` covers
 * both the list endpoint and its subpaths (dead-letters, run, etc.).
 */
const AUTO_POLLED_GET_PATHS: readonly string[] = [
  '/api/admin/usage',
  '/api/admin/dashboard',
  '/api/admin/leads/review',
  '/api/admin/analytics/deltas',
  '/api/admin/schedulers',
  '/api/admin/integrations/webhook-deliveries',
];

function isAutoPolledRead(req: Request): boolean {
  if (req.method !== 'GET') return false;
  const path = req.originalUrl.split('?')[0] ?? '';
  return AUTO_POLLED_GET_PATHS.some((p) => path === p || path.startsWith(p + '/'));
}

/**
 * Increment the per-tenant apiCalls counter on successful requests.
 * Attached as a pre-route middleware on `/api/chat` and `/api/admin`. The
 * increment runs in a `res.on('finish')` hook, which fires after the
 * upstream auth middleware has populated `res.locals.tenantId`.
 *
 * Skips: 4xx/5xx responses (auth fails, rate-limit hits, server errors),
 * requests with no resolved tenant, and the auto-polled GET allowlist
 * above. All counter failures are swallowed — tracking must never break
 * the request flow.
 */
export const trackApiCall: RequestHandler = (req, res, next) => {
  if (isAutoPolledRead(req)) {
    next();
    return;
  }

  res.on('finish', () => {
    const tenantId = res.locals['tenantId'];
    if (typeof tenantId !== 'string') return;
    if (res.statusCode >= 400) return;

    getUsageService()
      .trackApiCall(tenantId)
      .catch((err: unknown) => {
        logger.warn({ err, tenantId }, 'trackApiCall failed');
      });
  });

  next();
};
