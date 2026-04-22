import type { Job } from 'bullmq';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import {
  createWorker,
  defaultJobOptions,
  getQueue,
  QUEUE_NAMES,
} from '../../lib/queue/index.js';

const logger = pino({ name: 'knowledge-hit-purge-worker' });

/** Retention window for per-message RAG retrieval telemetry. */
export const KNOWLEDGE_HIT_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

export interface KnowledgeHitPurgeJobData {
  /** ISO string cutoff — rows with retrievedAt before this are deleted. */
  cutoff?: string;
}

export interface KnowledgeHitPurgeResult {
  deletedCount: number;
  cutoff: string;
}

/**
 * Deletes KnowledgeHit rows older than the retention window. Idempotent —
 * a second run finds no candidates and exits cleanly. Uses the
 * (tenant_id, retrieved_at) index for the range scan.
 */
export async function processKnowledgeHitPurge(
  job: Job<KnowledgeHitPurgeJobData>,
): Promise<KnowledgeHitPurgeResult> {
  const db = getDatabase();
  const cutoff = job.data.cutoff
    ? new Date(job.data.cutoff)
    : new Date(Date.now() - KNOWLEDGE_HIT_RETENTION_MS);

  logger.info({ jobId: job.id, cutoff: cutoff.toISOString() }, 'knowledge_hit_purge.start');

  const result = await db.knowledgeHit.deleteMany({
    where: { retrievedAt: { lt: cutoff } },
  });

  logger.info(
    { jobId: job.id, deletedCount: result.count, cutoff: cutoff.toISOString() },
    'knowledge_hit_purge.done',
  );

  return { deletedCount: result.count, cutoff: cutoff.toISOString() };
}

export function startKnowledgeHitPurgeWorker(): ReturnType<
  typeof createWorker<KnowledgeHitPurgeJobData>
> {
  const worker = createWorker<KnowledgeHitPurgeJobData>(
    QUEUE_NAMES.KNOWLEDGE_HIT_PURGE,
    processKnowledgeHitPurge,
    1,
  );

  worker.on('completed', (job) => {
    logger.info({ jobId: job.id }, 'knowledge_hit_purge.job_completed');
  });
  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, error: err.message }, 'knowledge_hit_purge.job_failed');
  });

  return worker;
}

/** Registers the daily sweep at 03:00 UTC. */
export async function scheduleKnowledgeHitPurge(): Promise<void> {
  const queue = getQueue(QUEUE_NAMES.KNOWLEDGE_HIT_PURGE);
  await queue.upsertJobScheduler(
    'knowledge-hit-purge-daily',
    { pattern: '0 3 * * *' },
    {
      name: 'knowledge-hit-purge',
      data: {},
      opts: defaultJobOptions(),
    },
  );
  logger.info('Scheduled knowledge-hit purge daily at 03:00 UTC');
}

export async function triggerKnowledgeHitPurge(cutoff?: string): Promise<string> {
  const queue = getQueue(QUEUE_NAMES.KNOWLEDGE_HIT_PURGE);
  const job = await queue.add(
    'knowledge-hit-purge-manual',
    cutoff ? { cutoff } : {},
    { ...defaultJobOptions(), jobId: `manual-knowledge-hit-purge-${Date.now()}` },
  );
  return job.id ?? '';
}
