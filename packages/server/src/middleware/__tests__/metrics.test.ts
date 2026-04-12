import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';
import { register } from 'prom-client';

import {
  metricsMiddleware,
  metricsHandler,
  httpRequestDuration,
  httpRequestsTotal,
  chatMessagesTotal,
  activeSseConnections,
} from '../metrics.js';

function createMockReq(overrides: Partial<Request> = {}): Request {
  return {
    method: 'GET',
    path: '/api/test',
    route: { path: '/test' },
    ...overrides,
  } as unknown as Request;
}

function createMockRes(): Response & { _finishHandler?: () => void } {
  const res = {
    statusCode: 200,
    on: vi.fn((event: string, handler: () => void) => {
      if (event === 'finish') {
        res._finishHandler = handler;
      }
    }),
    set: vi.fn(),
    end: vi.fn(),
    _finishHandler: undefined as (() => void) | undefined,
  } as unknown as Response & { _finishHandler?: () => void };
  return res;
}

describe('metrics middleware', () => {
  beforeEach(async () => {
    register.resetMetrics();
  });

  it('should call next and register a finish listener', () => {
    const req = createMockReq();
    const res = createMockRes();
    const next = vi.fn();

    metricsMiddleware(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.on).toHaveBeenCalledWith('finish', expect.any(Function));
  });

  it('should record request duration and increment counter on response finish', async () => {
    const req = createMockReq({ method: 'POST', path: '/api/chat' });
    const res = createMockRes();
    res.statusCode = 201;
    const next = vi.fn();

    metricsMiddleware(req, res, next);

    // Simulate response finishing
    res._finishHandler?.();

    const metrics = await register.getMetricsAsJSON();
    const durationMetric = metrics.find((m) => m.name === 'http_request_duration_seconds');
    const counterMetric = metrics.find((m) => m.name === 'http_requests_total');

    expect(durationMetric).toBeDefined();
    expect(counterMetric).toBeDefined();
  });

  it('should use req.path when req.route is undefined', async () => {
    const req = createMockReq({ route: undefined, path: '/api/fallback' });
    const res = createMockRes();
    res.statusCode = 200;
    const next = vi.fn();

    metricsMiddleware(req, res, next);
    res._finishHandler?.();

    const metrics = await register.metrics();
    expect(metrics).toContain('/api/fallback');
  });
});

describe('metricsHandler', () => {
  beforeEach(async () => {
    register.resetMetrics();
  });

  it('should return Prometheus text format with correct content type', async () => {
    const req = createMockReq();
    const res = createMockRes();
    const next = vi.fn();

    await metricsHandler(req, res, next);

    expect(res.set).toHaveBeenCalledWith('Content-Type', 'text/plain; version=0.0.4');
    expect(res.end).toHaveBeenCalledWith(expect.any(String));
  });

  it('should include expected metric names in output', async () => {
    // Generate some data so metrics appear
    chatMessagesTotal.inc({ tenant_id: 'test-tenant' });
    activeSseConnections.inc();
    httpRequestsTotal.inc({ method: 'GET', route: '/test', status_code: '200' });
    httpRequestDuration.observe({ method: 'GET', route: '/test', status_code: '200' }, 0.05);

    const req = createMockReq();
    const res = createMockRes();
    const next = vi.fn();

    await metricsHandler(req, res, next);

    const endMock = res.end as ReturnType<typeof vi.fn>;
    const output = String(endMock.mock.calls[0]?.[0] ?? '');

    expect(output).toContain('http_request_duration_seconds');
    expect(output).toContain('http_requests_total');
    expect(output).toContain('chat_messages_total');
    expect(output).toContain('active_sse_connections');
  });
});

describe('metric instruments', () => {
  beforeEach(async () => {
    register.resetMetrics();
  });

  it('should increment chatMessagesTotal with tenant_id label', async () => {
    chatMessagesTotal.inc({ tenant_id: 'tenant-abc' });
    chatMessagesTotal.inc({ tenant_id: 'tenant-abc' });
    chatMessagesTotal.inc({ tenant_id: 'tenant-xyz' });

    const metrics = await register.metrics();
    expect(metrics).toContain('chat_messages_total{tenant_id="tenant-abc"} 2');
    expect(metrics).toContain('chat_messages_total{tenant_id="tenant-xyz"} 1');
  });

  it('should track active SSE connections via gauge', async () => {
    activeSseConnections.inc();
    activeSseConnections.inc();
    activeSseConnections.dec();

    const metrics = await register.metrics();
    expect(metrics).toContain('active_sse_connections 1');
  });
});
