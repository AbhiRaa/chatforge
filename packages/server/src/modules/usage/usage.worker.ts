import type { Job } from 'bullmq';
import pino from 'pino';

import { getQueue, createWorker, defaultJobOptions, QUEUE_NAMES } from '../../lib/queue/index.js';
import { UsageService } from './usage.service.js';

const logger = pino({ name: 'usage-worker' });

async function processUsageFlush(_job: Job): Promise<void> {
  logger.info('Starting usage flush to database');

  const usageService = new UsageService();

  try {
    await usageService.flushToDatabase();
    logger.info('Usage flush completed');
  } catch (error) {
    logger.error({ error }, 'Usage flush failed');
    throw error;
  }
}

export function startUsageWorker(): ReturnType<typeof createWorker> {
  const worker = createWorker(
    QUEUE_NAMES.USAGE_FLUSH,
    processUsageFlush,
    1,
  );

  worker.on('completed', (job) => {
    logger.info({ jobId: job.id }, 'Usage flush job completed');
  });

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, error: err.message }, 'Usage flush job failed');
  });

  return worker;
}

export async function scheduleUsageFlush(): Promise<void> {
  const queue = getQueue(QUEUE_NAMES.USAGE_FLUSH);

  await queue.upsertJobScheduler(
    'usage-flush',
    { pattern: '0 * * * *' }, // Every hour
    {
      name: 'usage-flush',
      data: {},
      opts: defaultJobOptions(),
    },
  );

  logger.info('Scheduled hourly usage flush');
}

export async function triggerUsageFlush(): Promise<string> {
  const queue = getQueue(QUEUE_NAMES.USAGE_FLUSH);
  const job = await queue.add(
    'usage-flush-manual',
    {},
    { ...defaultJobOptions(), jobId: `manual-usage-flush-${Date.now()}` },
  );
  return job.id ?? '';
}
