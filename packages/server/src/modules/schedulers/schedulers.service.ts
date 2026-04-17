import type { Job, JobType, Queue } from 'bullmq';
import { getDatabase } from '../../config/database.js';
import { AppError } from '../../lib/errors.js';
import { getQueue, QUEUE_NAMES } from '../../lib/queue/index.js';
import { AdminService } from '../admin/admin.service.js';
import { triggerAnalyticsAggregation } from '../analytics/analytics.worker.js';
import { triggerContentSync } from '../integration/content-sync.worker.js';
import { triggerProductSync } from '../integration/sync.worker.js';
import { triggerLeadDecay } from '../lead/lead-decay.worker.js';
import { triggerUsageFlush } from '../usage/usage.worker.js';

export type SchedulerScope = 'tenant' | 'global' | 'none';
export type RequiresIntegration = 'WOOCOMMERCE' | null;

export interface SchedulerDefinition {
  id: string;
  queue: string;
  label: string;
  description: string;
  cadence: string;
  scope: SchedulerScope;
  canRunNow: boolean;
  requiresIntegration: RequiresIntegration;
}

export interface SchedulerCounts {
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  completed: number;
}

export interface SchedulerStatus extends SchedulerDefinition {
  paused: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastRunStatus: 'success' | 'failed' | 'unknown';
  lastError: string | null;
  counts: SchedulerCounts;
  integrationConnected: boolean;
}

export interface SchedulersSummary {
  totalWaiting: number;
  totalActive: number;
  totalFailed: number;
  deadLetters: number;
}

export interface DeadLetterItem {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  organization: string | null;
  retryCount: number;
  lastError: string | null;
  lastAttemptAt: string | null;
  createdAt: string;
}

/**
 * Static registry of every scheduled BullMQ queue the operator can see.
 * Cadence strings are display-only — the real cron lives in each worker's
 * `schedule*` function. `runNow: false` means the queue is event-driven.
 */
export const SCHEDULERS: readonly SchedulerDefinition[] = [
  {
    id: 'product-sync',
    queue: QUEUE_NAMES.PRODUCT_SYNC,
    label: 'Product catalog sync',
    description:
      'Pulls product, category, price, and stock data from the connected e-commerce platform (e.g. WooCommerce) and re-embeds only items whose content hash changed.',
    cadence: 'Every 6h',
    scope: 'tenant',
    canRunNow: true,
    requiresIntegration: 'WOOCOMMERCE',
  },
  {
    id: 'content-sync',
    queue: QUEUE_NAMES.CONTENT_SYNC,
    label: 'Website content sync',
    description:
      'Crawls configured pages/posts from the tenant website and refreshes the knowledge base so the bot stays current with policies, FAQs, and landing pages.',
    cadence: 'Daily 02:00 UTC + weekly Sun 03:00 UTC',
    scope: 'tenant',
    canRunNow: true,
    requiresIntegration: 'WOOCOMMERCE',
  },
  {
    id: 'analytics-aggregation',
    queue: QUEUE_NAMES.ANALYTICS_AGGREGATION,
    label: 'Analytics aggregation',
    description:
      "Rolls up yesterday's conversations, leads, handoffs, and top questions into the daily analytics table powering the Analytics page.",
    cadence: 'Daily 00:05 UTC',
    scope: 'tenant',
    canRunNow: true,
    requiresIntegration: null,
  },
  {
    id: 'usage-flush',
    queue: QUEUE_NAMES.USAGE_FLUSH,
    label: 'Usage flush',
    description:
      'Flushes the in-Redis message + token counters to the TenantUsage table. Drives the Usage page and per-tenant billing totals.',
    cadence: 'Hourly',
    scope: 'global',
    canRunNow: true,
    requiresIntegration: null,
  },
  {
    id: 'lead-decay',
    queue: QUEUE_NAMES.LEAD_DECAY,
    label: 'Lead score decay',
    description:
      'Recomputes scores for stale leads (>30 days since last activity) by applying the 0.5× staleness multiplier so the queue stays triaged.',
    cadence: 'Daily 03:00 UTC',
    scope: 'global',
    canRunNow: true,
    requiresIntegration: null,
  },
  {
    id: 'webhook',
    queue: QUEUE_NAMES.WEBHOOK,
    label: 'Lead webhook delivery',
    description:
      'Delivers captured leads to the configured webhook URL (Google Sheets, CRM, Slack). Retries with exponential backoff; terminal failures land in the Dead letters table below.',
    cadence: 'Event-driven',
    scope: 'none',
    canRunNow: false,
    requiresIntegration: null,
  },
] as const;

const COUNT_STATES: JobType[] = ['waiting', 'active', 'delayed', 'failed', 'completed'];

function yesterdayIso(): string {
  return new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
}

function toIso(ms: number | null | undefined): string | null {
  if (ms === null || ms === undefined) return null;
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

async function isWooCommerceConnected(tenantId: string): Promise<boolean> {
  const tenant = await getDatabase().tenant.findUnique({
    where: { id: tenantId },
    select: { platform: true, config: true },
  });
  if (!tenant || tenant.platform !== 'WOOCOMMERCE') return false;
  const config = (tenant.config as Record<string, unknown> | null) ?? {};
  const woo = config['woocommerce'] as { consumerKey?: string } | undefined;
  return Boolean(woo?.consumerKey);
}

async function describeQueue(
  def: SchedulerDefinition,
  integrationConnected: boolean,
): Promise<SchedulerStatus> {
  const queue: Queue = getQueue(def.queue);

  const [countsRaw, schedulers, completedHead, failedHead, paused] = await Promise.all([
    queue.getJobCounts(...COUNT_STATES),
    def.canRunNow ? queue.getJobSchedulers(0, 0, true) : Promise.resolve([]),
    queue.getJobs(['completed'], 0, 0, false),
    queue.getJobs(['failed'], 0, 0, false),
    queue.isPaused(),
  ]);

  const counts: SchedulerCounts = {
    waiting: countsRaw.waiting ?? 0,
    active: countsRaw.active ?? 0,
    delayed: countsRaw.delayed ?? 0,
    failed: countsRaw.failed ?? 0,
    completed: countsRaw.completed ?? 0,
  };

  const nextRunAt = schedulers[0]?.next ? toIso(schedulers[0].next) : null;

  const lastCompleted = completedHead[0];
  const lastFailed = failedHead[0];
  const lastCompletedAt = lastCompleted?.finishedOn ?? 0;
  const lastFailedAt = lastFailed?.finishedOn ?? 0;

  let lastRunAt: string | null = null;
  let lastRunStatus: SchedulerStatus['lastRunStatus'] = 'unknown';
  let lastError: string | null = null;

  if (lastCompletedAt === 0 && lastFailedAt === 0) {
    lastRunAt = null;
    lastRunStatus = 'unknown';
  } else if (lastCompletedAt >= lastFailedAt) {
    lastRunAt = toIso(lastCompletedAt);
    lastRunStatus = 'success';
  } else {
    lastRunAt = toIso(lastFailedAt);
    lastRunStatus = 'failed';
    lastError = lastFailed?.failedReason ?? null;
  }

  return {
    ...def,
    paused,
    nextRunAt,
    lastRunAt,
    lastRunStatus,
    lastError,
    counts,
    integrationConnected: def.requiresIntegration ? integrationConnected : true,
  };
}

export class SchedulersService {
  constructor(private readonly admin: AdminService = new AdminService()) {}

  getDefinition(id: string): SchedulerDefinition {
    const def = SCHEDULERS.find((s) => s.id === id);
    if (!def) {
      throw new AppError(`Unknown scheduler: ${id}`, 404, 'SCHEDULER_NOT_FOUND');
    }
    return def;
  }

  async list(tenantId: string): Promise<{
    schedulers: SchedulerStatus[];
    summary: SchedulersSummary;
  }> {
    const wcConnected = await isWooCommerceConnected(tenantId);
    const schedulers = await Promise.all(
      SCHEDULERS.map((def) => describeQueue(def, wcConnected)),
    );

    const totals = schedulers.reduce(
      (acc, s) => {
        acc.totalWaiting += s.counts.waiting;
        acc.totalActive += s.counts.active;
        acc.totalFailed += s.counts.failed;
        return acc;
      },
      { totalWaiting: 0, totalActive: 0, totalFailed: 0 },
    );

    const deadLetters = await getDatabase().lead.count({
      where: { tenantId, webhookStatus: 'dead' },
    });

    return {
      schedulers,
      summary: { ...totals, deadLetters },
    };
  }

  async runNow(id: string, tenantId: string): Promise<{ jobId: string }> {
    const def = this.getDefinition(id);

    if (!def.canRunNow) {
      throw new AppError(
        `${def.label} is event-driven and cannot be run manually`,
        400,
        'SCHEDULER_NOT_RUNNABLE',
      );
    }

    if (def.requiresIntegration === 'WOOCOMMERCE') {
      const tenant = await getDatabase().tenant.findUnique({
        where: { id: tenantId },
        select: { platform: true, config: true },
      });
      if (!tenant || tenant.platform !== 'WOOCOMMERCE') {
        throw new AppError(
          'Tenant is not a WooCommerce store',
          400,
          'SCHEDULER_NOT_CONNECTED',
        );
      }
      const config = (tenant.config as Record<string, unknown> | null) ?? {};
      const woo = config['woocommerce'] as { consumerKey?: string } | undefined;
      if (!woo?.consumerKey) {
        throw new AppError(
          'WooCommerce not configured for tenant',
          400,
          'SCHEDULER_NOT_CONNECTED',
        );
      }
    }

    switch (id) {
      case 'product-sync':
        return { jobId: await triggerProductSync(tenantId) };
      case 'content-sync':
        return { jobId: await triggerContentSync(tenantId) };
      case 'analytics-aggregation':
        return { jobId: await triggerAnalyticsAggregation(tenantId, yesterdayIso()) };
      case 'usage-flush':
        return { jobId: await triggerUsageFlush() };
      case 'lead-decay':
        return { jobId: await triggerLeadDecay() };
      default:
        throw new AppError(
          `No manual trigger wired for scheduler: ${id}`,
          400,
          'SCHEDULER_NOT_RUNNABLE',
        );
    }
  }

  async retryFailed(id: string): Promise<{ retried: number }> {
    const def = this.getDefinition(id);
    const queue = getQueue(def.queue);

    const failed = await queue.getJobs(['failed'], 0, 99);
    let retried = 0;
    for (const job of failed as Job[]) {
      try {
        await job.retry();
        retried += 1;
      } catch {
        // Race: job may have been retried/removed already. Skip.
      }
    }
    return { retried };
  }

  async listDeadLetters(tenantId: string): Promise<DeadLetterItem[]> {
    const db = getDatabase();
    const rows = await db.lead.findMany({
      where: { tenantId, webhookStatus: 'dead' },
      orderBy: [{ webhookLastAttemptAt: 'desc' }, { createdAt: 'desc' }],
      take: 50,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        organization: true,
        webhookRetryCount: true,
        webhookLastError: true,
        webhookLastAttemptAt: true,
        createdAt: true,
      },
    });

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      organization: r.organization,
      retryCount: r.webhookRetryCount,
      lastError: r.webhookLastError,
      lastAttemptAt: r.webhookLastAttemptAt ? r.webhookLastAttemptAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async replayDeadLetter(tenantId: string, leadId: string, userId: string): Promise<void> {
    await this.admin.retryLeadWebhook(tenantId, leadId, userId);
  }
}
