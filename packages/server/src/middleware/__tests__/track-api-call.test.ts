import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockTrackApiCall } = vi.hoisted(() => ({
  mockTrackApiCall: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../modules/usage/usage.service.js', () => ({
  UsageService: vi.fn().mockImplementation(() => ({
    trackApiCall: mockTrackApiCall,
  })),
}));

import { trackApiCall } from '../track-api-call.js';

interface Ctx {
  req: any;
  res: any;
  next: any;
  finish: () => void;
}

function createCtx(overrides: {
  method?: string;
  originalUrl?: string;
  statusCode?: number;
  tenantId?: string | null;
}): Ctx {
  const req = {
    method: overrides.method ?? 'POST',
    originalUrl: overrides.originalUrl ?? '/api/chat/messages',
  };

  const tenantId = 'tenantId' in overrides ? overrides.tenantId : 'tenant-1';

  // Minimal EventEmitter shim — only `on` + `emit('finish')` are exercised.
  const finishHandlers: Array<() => void> = [];
  const res = {
    statusCode: overrides.statusCode ?? 200,
    locals: tenantId === null || tenantId === undefined ? {} : { tenantId },
    on(event: string, cb: () => void) {
      if (event === 'finish') finishHandlers.push(cb);
    },
  };

  const next = vi.fn();
  const finish = (): void => {
    for (const h of finishHandlers) h();
  };

  return { req, res, next, finish };
}

describe('trackApiCall middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('increments counter on successful /api/chat request', () => {
    const { req, res, next, finish } = createCtx({
      method: 'POST',
      originalUrl: '/api/chat/messages',
    });
    trackApiCall(req, res, next);
    finish();
    expect(next).toHaveBeenCalled();
    expect(mockTrackApiCall).toHaveBeenCalledWith('tenant-1');
  });

  it('increments counter on successful /api/admin request', () => {
    const { req, res, next, finish } = createCtx({
      method: 'POST',
      originalUrl: '/api/admin/widget-config',
    });
    trackApiCall(req, res, next);
    finish();
    expect(mockTrackApiCall).toHaveBeenCalledWith('tenant-1');
  });

  it('skips when status is 4xx (auth failed, rate limit, validation)', () => {
    const { req, res, next, finish } = createCtx({ statusCode: 401 });
    trackApiCall(req, res, next);
    finish();
    expect(next).toHaveBeenCalled();
    expect(mockTrackApiCall).not.toHaveBeenCalled();
  });

  it('skips when status is 5xx', () => {
    const { req, res, next, finish } = createCtx({ statusCode: 500 });
    trackApiCall(req, res, next);
    finish();
    expect(mockTrackApiCall).not.toHaveBeenCalled();
  });

  it('skips when no tenant resolved (auth never populated res.locals)', () => {
    const { req, res, next, finish } = createCtx({ tenantId: null });
    trackApiCall(req, res, next);
    finish();
    expect(mockTrackApiCall).not.toHaveBeenCalled();
  });

  it('skips GET /api/admin/usage to prevent UsagePage self-inflation', () => {
    const { req, res, next, finish } = createCtx({
      method: 'GET',
      originalUrl: '/api/admin/usage?days=30',
    });
    trackApiCall(req, res, next);
    finish();
    expect(mockTrackApiCall).not.toHaveBeenCalled();
  });

  it.each([
    ['/api/admin/dashboard', 'DashboardPage + Sidebar 30/60s polling'],
    ['/api/admin/leads/review', 'Sidebar review-queue badge 60s polling'],
    ['/api/admin/analytics/deltas', 'Sidebar 5-min sparkline polling'],
    ['/api/admin/schedulers', 'SchedulersPage 15s polling'],
    ['/api/admin/schedulers/dead-letters', 'SchedulersPage 15s polling (subpath)'],
    ['/api/admin/integrations/webhook-deliveries', 'IntegrationsPage 60s polling'],
  ])('skips auto-polled GET %s (%s)', (path) => {
    const { req, res, next, finish } = createCtx({ method: 'GET', originalUrl: path });
    trackApiCall(req, res, next);
    finish();
    expect(mockTrackApiCall).not.toHaveBeenCalled();
  });

  it('still counts non-GET methods on GET-excluded paths', () => {
    // POST /api/admin/schedulers/{id}/run is real, intentionally counted —
    // GET exclusions are method-specific.
    const { req, res, next, finish } = createCtx({
      method: 'POST',
      originalUrl: '/api/admin/schedulers/lead-decay/run',
    });
    trackApiCall(req, res, next);
    finish();
    expect(mockTrackApiCall).toHaveBeenCalledWith('tenant-1');
  });

  it('skips POST /api/chat/visit (widget visit beacon) to prevent funnel self-inflation', () => {
    const { req, res, next, finish } = createCtx({
      method: 'POST',
      originalUrl: '/api/chat/visit',
    });
    trackApiCall(req, res, next);
    finish();
    expect(mockTrackApiCall).not.toHaveBeenCalled();
  });

  it('still counts non-POST methods on POST-excluded paths', () => {
    // The POST exclusion is method-specific — hypothetical GET /api/chat/visit
    // would still be counted. Protects against accidental over-exclusion if
    // the path list grows.
    const { req, res, next, finish } = createCtx({
      method: 'GET',
      originalUrl: '/api/chat/visit',
    });
    trackApiCall(req, res, next);
    finish();
    expect(mockTrackApiCall).toHaveBeenCalledWith('tenant-1');
  });

  it('counts GET admin paths NOT on the auto-polled list', () => {
    const { req, res, next, finish } = createCtx({
      method: 'GET',
      originalUrl: '/api/admin/conversations?limit=10',
    });
    trackApiCall(req, res, next);
    finish();
    expect(mockTrackApiCall).toHaveBeenCalledWith('tenant-1');
  });

  it('does not break the request when the counter throws', () => {
    mockTrackApiCall.mockRejectedValueOnce(new Error('redis down'));
    const { req, res, next, finish } = createCtx({});
    trackApiCall(req, res, next);
    finish();
    expect(next).toHaveBeenCalled();
    // No throw — handler returns normally.
  });

  it('attributes the counter to the resolved tenant (isolation)', () => {
    const { req, res, next, finish } = createCtx({ tenantId: 'tenant-A' });
    trackApiCall(req, res, next);
    finish();
    expect(mockTrackApiCall).toHaveBeenCalledWith('tenant-A');

    mockTrackApiCall.mockClear();
    const ctx2 = createCtx({ tenantId: 'tenant-B' });
    trackApiCall(ctx2.req, ctx2.res, ctx2.next);
    ctx2.finish();
    expect(mockTrackApiCall).toHaveBeenCalledWith('tenant-B');
  });
});
