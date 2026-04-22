import { Queue, Worker, type JobsOptions, type Processor } from 'bullmq';
import { parseEnv } from '../../config/env.js';

export const QUEUE_NAMES = {
  PRODUCT_SYNC: 'product-sync',
  CONTENT_SYNC: 'content-sync',
  ANALYTICS_AGGREGATION: 'analytics-aggregation',
  USAGE_FLUSH: 'usage-flush',
  WEBHOOK: 'webhook',
  LEAD_DECAY: 'lead-decay',
  TENANT_PURGE: 'tenant-purge',
  KNOWLEDGE_HIT_PURGE: 'knowledge-hit-purge',
} as const;

let connection: { host: string; port: number } | undefined;

function getConnection(): { host: string; port: number } {
  if (!connection) {
    const env = parseEnv();
    const url = new URL(env.BULL_REDIS_URL);
    connection = {
      host: url.hostname,
      port: parseInt(url.port, 10) || 6379,
    };
  }
  return connection;
}

const queues = new Map<string, Queue>();

export function getQueue(name: string): Queue {
  let queue = queues.get(name);
  if (!queue) {
    queue = new Queue(name, { connection: getConnection() });
    queues.set(name, queue);
  }
  return queue;
}

export function createWorker<T = unknown>(
  name: string,
  processor: Processor<T>,
  concurrency: number = 1,
): Worker<T> {
  return new Worker<T>(name, processor, {
    connection: getConnection(),
    concurrency,
  });
}

export function defaultJobOptions(): JobsOptions {
  return {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 500 },
  };
}

export async function closeAllQueues(): Promise<void> {
  const promises = Array.from(queues.values()).map((q) => q.close());
  await Promise.all(promises);
  queues.clear();
}
