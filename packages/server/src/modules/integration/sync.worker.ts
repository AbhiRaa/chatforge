import type { Job } from 'bullmq';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import { getQueue, createWorker, defaultJobOptions, QUEUE_NAMES } from '../../lib/queue/index.js';
import { SyncService } from './sync.service.js';
import type { WooCommerceConfig } from './woocommerce.adapter.js';

const logger = pino({ name: 'sync-worker' });

export interface ProductSyncJobData {
  tenantId: string;
}

async function processProductSync(job: Job<ProductSyncJobData>): Promise<void> {
  const { tenantId } = job.data;
  logger.info({ tenantId, jobId: job.id }, 'Starting product sync');

  const db = getDatabase();
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settings: true, config: true },
  });

  const config = (tenant?.config ?? tenant?.settings ?? {}) as Record<string, unknown>;
  const wooCommerceConfig = config['woocommerce'] as WooCommerceConfig | undefined;

  if (!wooCommerceConfig?.url || !wooCommerceConfig?.consumerKey || !wooCommerceConfig?.consumerSecret) {
    logger.warn({ tenantId }, 'Skipping sync — missing WooCommerce config');
    return;
  }

  const syncService = new SyncService();

  try {
    const result = await syncService.syncProducts(tenantId, wooCommerceConfig);
    logger.info({ tenantId, ...result }, 'Product sync completed');
  } catch (error) {
    logger.error({ tenantId, error }, 'Product sync failed');
    throw error;
  }
}

export function startSyncWorker(): ReturnType<typeof createWorker<ProductSyncJobData>> {
  const worker = createWorker<ProductSyncJobData>(
    QUEUE_NAMES.PRODUCT_SYNC,
    processProductSync,
    1,
  );

  worker.on('completed', (job) => {
    logger.info({ jobId: job.id }, 'Sync job completed');
  });

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, error: err.message }, 'Sync job failed');
  });

  return worker;
}

export async function scheduleProductSyncForAllTenants(): Promise<void> {
  const db = getDatabase();
  const queue = getQueue(QUEUE_NAMES.PRODUCT_SYNC);

  const tenants = await db.tenant.findMany({
    where: { platform: 'WOOCOMMERCE' },
    select: { id: true },
  });

  for (const tenant of tenants) {
    const jobId = `product-sync-${tenant.id}`;

    await queue.upsertJobScheduler(
      jobId,
      { pattern: '0 */6 * * *' },
      {
        name: 'product-sync',
        data: { tenantId: tenant.id },
        opts: defaultJobOptions(),
      },
    );

    logger.info({ tenantId: tenant.id, jobId }, 'Scheduled product sync every 6 hours');
  }
}

export async function triggerProductSync(tenantId: string): Promise<string> {
  const queue = getQueue(QUEUE_NAMES.PRODUCT_SYNC);

  const job = await queue.add(
    'product-sync-manual',
    { tenantId },
    { ...defaultJobOptions(), jobId: `manual-sync-${tenantId}-${Date.now()}` },
  );

  return job.id ?? '';
}
