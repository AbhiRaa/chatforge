import type { Job } from 'bullmq';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import { getQueue, createWorker, defaultJobOptions, QUEUE_NAMES } from '../../lib/queue/index.js';
import { ContentSyncService } from './content-sync.service.js';
import type { WooCommerceConfig } from './woocommerce.adapter.js';

const logger = pino({ name: 'content-sync-worker' });

export type ContentSyncCadence = 'daily' | 'weekly';

export interface ContentSyncJobData {
  tenantId: string;
  cadence: ContentSyncCadence;
}

async function processContentSync(job: Job<ContentSyncJobData>): Promise<void> {
  const { tenantId, cadence } = job.data;
  logger.info({ tenantId, cadence, jobId: job.id, jobName: job.name }, 'Starting content sync');

  const db = getDatabase();
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settings: true, config: true },
  });

  const config = (tenant?.config ?? tenant?.settings ?? {}) as Record<string, unknown>;
  const wooCommerceConfig = config['woocommerce'] as WooCommerceConfig | undefined;

  if (!wooCommerceConfig?.url || !wooCommerceConfig?.consumerKey || !wooCommerceConfig?.consumerSecret) {
    logger.warn({ tenantId, cadence }, 'Skipping content sync — missing WooCommerce config');
    return;
  }

  const service = new ContentSyncService();

  try {
    const result =
      cadence === 'weekly'
        ? await service.syncWeekly(tenantId, wooCommerceConfig)
        : await service.syncDaily(tenantId, wooCommerceConfig);
    logger.info({ tenantId, cadence, ...result }, 'Content sync completed');
  } catch (error) {
    logger.error({ tenantId, cadence, error }, 'Content sync failed');
    throw error;
  }
}

export function startContentSyncWorker(): ReturnType<typeof createWorker<ContentSyncJobData>> {
  const worker = createWorker<ContentSyncJobData>(
    QUEUE_NAMES.CONTENT_SYNC,
    processContentSync,
    1,
  );

  worker.on('completed', (job) => {
    logger.info({ jobId: job.id, jobName: job.name }, 'Content sync job completed');
  });

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, jobName: job?.name, error: err.message }, 'Content sync job failed');
  });

  return worker;
}

/**
 * Schedules two recurring jobs per WooCommerce tenant on the CONTENT_SYNC queue:
 *   - content-sync-daily    02:00 UTC every day     (pages/gateways/shipping/settings)
 *   - content-sync-weekly   03:00 UTC every Sunday  (product categories)
 *
 * Rationale for the two cadences: daily sources change infrequently but we want
 * next-day freshness on policy updates. Categories almost never change, and the
 * weekly cadence keeps re-embedding costs near zero even as the product count
 * grows into the thousands.
 */
export async function scheduleContentSyncForAllTenants(): Promise<void> {
  const db = getDatabase();
  const queue = getQueue(QUEUE_NAMES.CONTENT_SYNC);

  const tenants = await db.tenant.findMany({
    where: { platform: 'WOOCOMMERCE' },
    select: { id: true },
  });

  for (const tenant of tenants) {
    const dailyJobId = `content-sync-daily-${tenant.id}`;
    await queue.upsertJobScheduler(
      dailyJobId,
      { pattern: '0 2 * * *' },
      {
        name: 'content-sync-daily',
        data: { tenantId: tenant.id, cadence: 'daily' },
        opts: defaultJobOptions(),
      },
    );

    const weeklyJobId = `content-sync-weekly-${tenant.id}`;
    await queue.upsertJobScheduler(
      weeklyJobId,
      { pattern: '0 3 * * 0' },
      {
        name: 'content-sync-weekly',
        data: { tenantId: tenant.id, cadence: 'weekly' },
        opts: defaultJobOptions(),
      },
    );

    logger.info(
      { tenantId: tenant.id, dailyJobId, weeklyJobId },
      'Scheduled content sync (daily + weekly)',
    );
  }
}

export async function triggerContentSync(
  tenantId: string,
  cadence: ContentSyncCadence = 'daily',
): Promise<string> {
  const queue = getQueue(QUEUE_NAMES.CONTENT_SYNC);

  const job = await queue.add(
    `content-sync-${cadence}-manual`,
    { tenantId, cadence },
    { ...defaultJobOptions(), jobId: `manual-content-${cadence}-${tenantId}-${Date.now()}` },
  );

  return job.id ?? '';
}
