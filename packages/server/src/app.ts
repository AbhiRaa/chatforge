import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import pino from 'pino';
import { parseEnv, type Env } from './config/index.js';
import { getDatabase } from './config/database.js';
import { getRedis } from './config/redis.js';
import {
  errorHandler,
  resolveTenant,
  createRateLimiter,
  metricsMiddleware,
  metricsHandler,
  trackApiCall,
} from './middleware/index.js';
import { createAuthRouter } from './modules/auth/auth.router.js';
import { createChatRouter, createChatStreamRouter } from './modules/chat/chat.router.js';
import { createTenantRouter } from './modules/tenant/tenant.router.js';
import { createAnalyticsRouter } from './modules/analytics/analytics.router.js';
import { createKnowledgeRouter } from './modules/knowledge/knowledge.router.js';
import { createIntegrationRouter } from './modules/integration/integration.router.js';
import { createWidgetRouter } from './modules/widget/widget.router.js';
import { createAdminRouter } from './modules/admin/admin.router.js';
import { createOnboardingRouter } from './modules/onboarding/onboarding.router.js';
import { createUsageRouter } from './modules/usage/usage.router.js';
import { closeAllQueues } from './lib/queue/index.js';
import { mountStaticAssets } from './lib/static-assets.js';
import { streamBroker } from './modules/chat/stream-broker.js';
import { startSyncWorker, scheduleProductSyncForAllTenants } from './modules/integration/sync.worker.js';
import {
  startContentSyncWorker,
  scheduleContentSyncForAllTenants,
} from './modules/integration/content-sync.worker.js';
import { startAnalyticsWorker, scheduleAnalyticsAggregation } from './modules/analytics/analytics.worker.js';
import { startUsageWorker, scheduleUsageFlush } from './modules/usage/usage.worker.js';
import { startWebhookWorker, setOnDeadHook } from './modules/lead/webhook.worker.js';
import { webhookDeadAlertHandler } from './modules/lead/webhook-alerting.js';
import { startLeadDecayWorker, scheduleLeadDecay } from './modules/lead/lead-decay.worker.js';
import {
  startTenantPurgeWorker,
  scheduleTenantPurge,
} from './modules/tenant/tenant-purge.worker.js';
import {
  startKnowledgeHitPurgeWorker,
  scheduleKnowledgeHitPurge,
} from './modules/knowledge/knowledge-hit-purge.worker.js';

export function createApp(): { app: Express; logger: pino.Logger; env: Env } {
  const env = parseEnv();
  const logger = pino({ level: env.NODE_ENV === 'production' ? 'info' : 'debug' });
  const app = express();

  // Trust the first hop in front of us (Caddy / Nginx / any reverse
  // proxy) so req.ip surfaces the real client IP from X-Forwarded-For
  // instead of 127.0.0.1. Without this, the Redis rate limiter at
  // middleware/rate-limit.ts keys every anonymous visitor into a
  // single bucket and one visitor can knock chat offline for everyone.
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS.split(','), credentials: true }));
  app.use(express.json());
  app.use(pinoHttp({ logger }));
  app.use(metricsMiddleware);

  app.get('/metrics', metricsHandler);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/healthz', async (_req, res) => {
    let db = false;
    let redis = false;

    try {
      await getDatabase().$queryRaw`SELECT 1`;
      db = true;
    } catch {
      // db unreachable
    }

    try {
      await getRedis().ping();
      redis = true;
    } catch {
      // redis unreachable
    }

    const healthy = db && redis;
    res.status(healthy ? 200 : 503).json({ status: healthy ? 'healthy' : 'unhealthy', db, redis });
  });

  const chatRateLimiter = createRateLimiter(3600000, 60);

  app.use('/api/auth', createAuthRouter());
  // Persistent SSE channel (TODO-220 Commit 7). Mounted BEFORE the main
  // chat router so it bypasses `chatRateLimiter` — one long-lived
  // EventSource connection should not count as 60 rate-limit hits. Auth
  // flows via `resolveTenant` (header or `?key=` query param for
  // EventSource). `trackApiCall` is skipped too: a persistent subscriber
  // isn't an "api call" in the usage-metering sense.
  app.use('/api/chat/stream', resolveTenant, createChatStreamRouter());
  app.use('/api/chat', resolveTenant, chatRateLimiter, trackApiCall, createChatRouter());
  app.use('/api/tenants', createTenantRouter());
  app.use('/api/analytics', createAnalyticsRouter());
  app.use('/api/knowledge', resolveTenant, createKnowledgeRouter());
  app.use('/api/integration', createIntegrationRouter());
  app.use('/api/widget', createWidgetRouter());
  // trackApiCall is mounted at the /api/admin root so it covers all three
  // admin subtrees (admin router, onboarding router, usage router). The
  // inner requireAuth middleware populates res.locals.tenantId before any
  // route handler runs, so the res.on('finish') hook inside trackApiCall
  // sees the correct tenant.
  app.use('/api/admin', trackApiCall);
  app.use('/api/admin', createAdminRouter());
  app.use('/api/admin', createOnboardingRouter());
  app.use('/api/admin/usage', createUsageRouter());

  // Fallback for single-container hosts (e.g. the Render free-tier demo)
  // that don't run a separate Caddy reverse proxy — see caddy/Caddyfile
  // for the equivalent routes in the multi-container prod deploy.
  mountStaticAssets(app);

  app.use(errorHandler);

  return { app, logger, env };
}

const { app, logger, env } = createApp();
const server = app.listen(env.PORT, () => {
  logger.info(`ChatForge server listening on port ${env.PORT}`);

  if (env.NODE_ENV !== 'test') {
    startSyncWorker();
    scheduleProductSyncForAllTenants().catch((err) => {
      logger.error({ error: err }, 'Failed to schedule product sync jobs');
    });

    startContentSyncWorker();
    scheduleContentSyncForAllTenants().catch((err) => {
      logger.error({ error: err }, 'Failed to schedule content sync jobs');
    });

    startAnalyticsWorker();
    scheduleAnalyticsAggregation().catch((err) => {
      logger.error({ error: err }, 'Failed to schedule analytics aggregation jobs');
    });

    startUsageWorker();
    scheduleUsageFlush().catch((err) => {
      logger.error({ error: err }, 'Failed to schedule usage flush jobs');
    });

    setOnDeadHook((info) => {
      void webhookDeadAlertHandler({
        leadId: info.id,
        tenantId: info.tenantId ?? 'unknown',
        email: info.email,
        webhookUrl: info.webhookUrl,
        lastError: info.lastError,
        retryCount: info.retryCount,
      });
    });
    startWebhookWorker();

    startLeadDecayWorker();
    scheduleLeadDecay().catch((err) => {
      logger.error({ error: err }, 'Failed to schedule lead decay job');
    });

    startTenantPurgeWorker();
    scheduleTenantPurge().catch((err) => {
      logger.error({ error: err }, 'Failed to schedule tenant purge job');
    });

    startKnowledgeHitPurgeWorker();
    scheduleKnowledgeHitPurge().catch((err) => {
      logger.error({ error: err }, 'Failed to schedule knowledge-hit purge job');
    });
  }
});

function gracefulShutdown(signal: string): void {
  logger.info(`Received ${signal}. Shutting down gracefully...`);

  const forceExitTimeout = setTimeout(() => {
    logger.error('Graceful shutdown timed out after 10s, forcing exit');
    process.exit(1);
  }, 10_000);

  server.close(async () => {
    try {
      // Drain persistent SSE subscribers first so their long-lived
      // connections don't keep the Node process alive past
      // `server.close()`'s intended window. TODO-232 H2: closeAll was
      // defined on the broker but never wired here, so widgets waited
      // for the 10s force-exit timeout instead of getting an immediate
      // drop + Last-Event-ID replay against the new instance.
      streamBroker.closeAll();
      await closeAllQueues();
      await getDatabase().$disconnect();
      await getRedis().quit();

      clearTimeout(forceExitTimeout);
      logger.info('Graceful shutdown complete');
      process.exit(0);
    } catch (err) {
      logger.error({ error: err }, 'Error during graceful shutdown');
      clearTimeout(forceExitTimeout);
      process.exit(1);
    }
  });
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
