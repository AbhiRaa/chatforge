import type { Job } from 'bullmq';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import {
  createWorker,
  defaultJobOptions,
  getQueue,
  QUEUE_NAMES,
} from '../../lib/queue/index.js';
import { TENANT_GRACE_PERIOD_MS } from './tenant.service.js';

const logger = pino({ name: 'tenant-purge-worker' });

/**
 * Hard-deletes tenants whose soft-delete is past the grace period. The
 * cascade rules on Tenant → (Conversations, Leads, ApiKeys, Knowledge,
 * etc.) take care of child tables atomically — we only call `tenant.delete`.
 *
 * Cadence: every 6 hours. Not more frequent (a full-table scan every few
 * minutes is wasteful) and not less (day-7 purges shouldn't have to wait
 * more than a handful of hours past their cutoff).
 */
export interface TenantPurgeJobData {
  /** ISO string cutoff — tenants soft-deleted before this are purged. */
  cutoff?: string;
}

export interface TenantPurgeResult {
  candidateCount: number;
  purgedCount: number;
  failedCount: number;
}

export async function processTenantPurge(
  job: Job<TenantPurgeJobData>,
): Promise<TenantPurgeResult> {
  const db = getDatabase();
  const now = new Date();
  const cutoff = job.data.cutoff
    ? new Date(job.data.cutoff)
    : new Date(now.getTime() - TENANT_GRACE_PERIOD_MS);

  logger.info(
    { jobId: job.id, cutoff: cutoff.toISOString(), now: now.toISOString() },
    'tenant_purge.start',
  );

  // `not: null` is belt-and-suspenders — the `lt: cutoff` filter can't match
  // null values in Postgres, but being explicit makes the intent obvious.
  const candidates = await db.tenant.findMany({
    where: {
      deletedAt: { lt: cutoff, not: null },
    },
    select: { id: true, slug: true, name: true, deletedAt: true },
  });

  logger.info(
    { jobId: job.id, candidateCount: candidates.length },
    'tenant_purge.candidates_found',
  );

  let purgedCount = 0;
  let failedCount = 0;

  for (const t of candidates) {
    const ageDays = t.deletedAt
      ? Math.floor((now.getTime() - t.deletedAt.getTime()) / (24 * 60 * 60 * 1000))
      : -1;
    logger.warn(
      {
        tenantId: t.id,
        slug: t.slug,
        name: t.name,
        softDeletedAt: t.deletedAt?.toISOString() ?? null,
        ageDays,
      },
      'tenant.purge_pending',
    );
    try {
      await db.tenant.delete({ where: { id: t.id } });
      purgedCount += 1;
      logger.warn({ tenantId: t.id, slug: t.slug }, 'tenant.purged');
    } catch (err) {
      failedCount += 1;
      logger.error({ err, tenantId: t.id, slug: t.slug }, 'tenant.purge_failed');
      // Intentionally swallow — one bad tenant shouldn't stop the sweep.
    }
  }

  logger.info(
    {
      jobId: job.id,
      candidateCount: candidates.length,
      purgedCount,
      failedCount,
    },
    'tenant_purge.done',
  );

  return {
    candidateCount: candidates.length,
    purgedCount,
    failedCount,
  };
}

export function startTenantPurgeWorker(): ReturnType<
  typeof createWorker<TenantPurgeJobData>
> {
  const worker = createWorker<TenantPurgeJobData>(
    QUEUE_NAMES.TENANT_PURGE,
    processTenantPurge,
    1,
  );

  worker.on('completed', (job) => {
    logger.info({ jobId: job.id }, 'tenant_purge.job_completed');
  });
  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, error: err.message }, 'tenant_purge.job_failed');
  });

  return worker;
}

/**
 * Registers the recurring tenant-purge sweep. Cadence: every 6 hours.
 * Single global job — iterates all soft-deleted tenants internally.
 */
export async function scheduleTenantPurge(): Promise<void> {
  const queue = getQueue(QUEUE_NAMES.TENANT_PURGE);
  await queue.upsertJobScheduler(
    'tenant-purge-every-6h',
    { pattern: '0 */6 * * *' },
    {
      name: 'tenant-purge',
      data: {},
      opts: defaultJobOptions(),
    },
  );
  logger.info('Scheduled tenant-purge sweep every 6 hours');
}

export async function triggerTenantPurge(cutoff?: string): Promise<string> {
  const queue = getQueue(QUEUE_NAMES.TENANT_PURGE);
  const job = await queue.add(
    'tenant-purge-manual',
    cutoff ? { cutoff } : {},
    { ...defaultJobOptions(), jobId: `manual-tenant-purge-${Date.now()}` },
  );
  return job.id ?? '';
}
