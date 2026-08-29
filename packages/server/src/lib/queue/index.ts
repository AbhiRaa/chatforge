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

export interface BullConnectionOptions {
  host: string;
  port: number;
  username?: string;
  password?: string;
  tls?: Record<string, never>;
  maxRetriesPerRequest: null;
  enableReadyCheck: boolean;
}

export function parseRedisConnectionUrl(rawUrl: string): BullConnectionOptions {
  const url = new URL(rawUrl);
  return {
    host: url.hostname,
    port: parseInt(url.port, 10) || 6379,
    ...(url.username ? { username: url.username } : {}),
    ...(url.password ? { password: url.password } : {}),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };
}

let connection: BullConnectionOptions | undefined;

function getConnection(): BullConnectionOptions {
  if (!connection) {
    const env = parseEnv();
    connection = parseRedisConnectionUrl(env.BULL_REDIS_URL);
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
