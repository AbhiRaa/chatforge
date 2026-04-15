import type { RequestHandler } from 'express';
import { Counter, Gauge, Histogram, register } from 'prom-client';

export const httpRequestDuration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests in seconds',
  labelNames: ['method', 'route', 'status_code'] as const,
  buckets: [0.01, 0.05, 0.1, 0.5, 1, 2, 5],
});

export const httpRequestsTotal = new Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code'] as const,
});

export const chatMessagesTotal = new Counter({
  name: 'chat_messages_total',
  help: 'Total number of chat messages processed',
  labelNames: ['tenant_id'] as const,
});

export const activeSseConnections = new Gauge({
  name: 'active_sse_connections',
  help: 'Number of active SSE connections',
});

// ---------- Lead pipeline instruments ----------

export const leadCapturedTotal = new Counter({
  name: 'lead_captured_total',
  help: 'Leads created or updated by the reducer',
  labelNames: ['tenant_id', 'type', 'priority'] as const,
});

export const leadSignalEmittedTotal = new Counter({
  name: 'lead_signal_emitted_total',
  help: 'Signals written to lead_signals',
  labelNames: ['tenant_id', 'source', 'signal_type'] as const,
});

export const leadReducerRebuildDuration = new Histogram({
  name: 'lead_reducer_rebuild_duration_seconds',
  help: 'Wall time for LeadReducer.rebuild',
  labelNames: ['tenant_id'] as const,
  buckets: [0.01, 0.05, 0.1, 0.5, 1, 2, 5],
});

export const leadWebhookDeliveryDuration = new Histogram({
  name: 'lead_webhook_delivery_duration_seconds',
  help: 'Wall time from enqueue to terminal outcome',
  labelNames: ['tenant_id', 'outcome'] as const, // outcome ∈ {delivered, dead}
  buckets: [0.1, 0.5, 1, 5, 10, 30, 60, 300],
});

export const leadWebhookDeadTotal = new Counter({
  name: 'lead_webhook_dead_total',
  help: 'Webhook deliveries that hit the dead state',
  labelNames: ['tenant_id'] as const,
});

export const leadCatalogMissTotal = new Counter({
  name: 'lead_catalog_miss_total',
  help: 'Product intent in user message but no catalog chunk match',
  labelNames: ['tenant_id'] as const,
});

export const leadSignalMismatchTotal = new Counter({
  name: 'lead_signal_mismatch_total',
  help: 'LLM/regex disagreements recorded by shadow extractor',
  labelNames: ['tenant_id', 'field'] as const,
});

export const metricsMiddleware: RequestHandler = (req, res, next) => {
  const start = process.hrtime.bigint();

  res.on('finish', () => {
    const durationNs = Number(process.hrtime.bigint() - start);
    const durationSeconds = durationNs / 1e9;
    const route = req.route?.path || req.path;
    const labels = {
      method: req.method,
      route,
      status_code: String(res.statusCode),
    };

    httpRequestDuration.observe(labels, durationSeconds);
    httpRequestsTotal.inc(labels);
  });

  next();
};

export const metricsHandler: RequestHandler = async (_req, res) => {
  res.set('Content-Type', 'text/plain; version=0.0.4');
  const metrics = await register.metrics();
  res.end(metrics);
};
