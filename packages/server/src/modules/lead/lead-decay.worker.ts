import type { Job } from 'bullmq';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import {
  createWorker,
  defaultJobOptions,
  getQueue,
  QUEUE_NAMES,
} from '../../lib/queue/index.js';
import {
  computeScore,
  getTenantScoringWeights,
  type LlmConfidence,
} from './lead-scorer.js';

const logger = pino({ name: 'lead-decay-worker' });

/**
 * Scheduled worker that recomputes scores for leads whose `lastActivityAt` is
 * older than the decay threshold. The scorer already halves scores when
 * `staleAgeDays > 30`; this job surfaces that decay on-disk so dashboards and
 * webhook filters see the decayed score without waiting for a fresh signal.
 *
 * Critically, `lastActivityAt` is NOT touched here — that column is the decay
 * clock. Only reducer rebuilds or fresh signals should reset it.
 */
export interface LeadDecayJobData {
  /** Earliest activity cutoff; defaults to now - 30 days. ISO string. */
  cutoff?: string;
}

const DECAY_THRESHOLD_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

interface DecayCandidate {
  id: string;
  score: number;
  tenantId: string;
  email: string | null;
  phone: string | null;
  name: string | null;
  organization: string | null;
  productInterests: string[];
  tags: string[];
  type: string;
  lastActivityAt: Date;
  scoreBreakdown: unknown;
}

export async function processDecay(job: Job<LeadDecayJobData>): Promise<void> {
  const db = getDatabase();
  const cutoff = job.data.cutoff
    ? new Date(job.data.cutoff)
    : new Date(Date.now() - DECAY_THRESHOLD_DAYS * DAY_MS);

  logger.info({ jobId: job.id, cutoff: cutoff.toISOString() }, 'Lead decay sweep starting');

  const candidates = (await db.lead.findMany({
    where: {
      lastActivityAt: { lt: cutoff },
      score: { gt: 0 },
    },
    select: {
      id: true,
      score: true,
      tenantId: true,
      email: true,
      phone: true,
      name: true,
      organization: true,
      productInterests: true,
      tags: true,
      type: true,
      lastActivityAt: true,
      scoreBreakdown: true,
    },
  })) as DecayCandidate[];

  if (candidates.length === 0) {
    logger.info({ jobId: job.id }, 'No stale leads to decay');
    return;
  }

  // Cache weights per tenant — a sweep typically touches many leads under the
  // same tenant; one tenant.findUnique per tenant avoids N+1.
  const weightsByTenant = new Map<string, ReturnType<typeof getTenantScoringWeights>>();
  async function loadWeights(tenantId: string) {
    if (weightsByTenant.has(tenantId)) return weightsByTenant.get(tenantId);
    try {
      const tenant = await db.tenant.findUnique({
        where: { id: tenantId },
        select: { config: true },
      });
      const w = getTenantScoringWeights(tenant?.config);
      weightsByTenant.set(tenantId, w);
      return w;
    } catch (err) {
      logger.warn({ err, tenantId }, 'Failed to load tenant config for decay');
      weightsByTenant.set(tenantId, undefined);
      return undefined;
    }
  }

  let updated = 0;
  for (const lead of candidates) {
    try {
      const weights = await loadWeights(lead.tenantId);
      const staleAgeDays = Math.max(
        0,
        Math.floor((Date.now() - new Date(lead.lastActivityAt).getTime()) / DAY_MS),
      );

      // Inputs mirror the reducer's scoring call, reconstructed from the lead
      // row. Intent flags fold into the tags list; wcCustomer maps from type.
      const scoring = computeScore(
        {
          email: lead.email,
          phone: lead.phone,
          name: lead.name,
          organization: lead.organization,
          wcCustomer: lead.type === 'customer',
          bulkInquiry: lead.tags.includes('bulk_inquiry'),
          quantity: null,
          oosWithContact:
            lead.tags.includes('out_of_stock') &&
            !!(lead.email || lead.phone || lead.organization),
          productInterestCount: lead.productInterests.length,
          handoffRequested: false,
          exitIntentWithContact:
            lead.tags.includes('exit_intent') &&
            !!(lead.email || lead.phone || lead.organization),
          // The original LLM-confidence signal is lost once the row lands; treat
          // on-disk as 'high' so the decay multiplier is the only adjustment.
          llmConfidence: 'high' satisfies LlmConfidence,
          staleAgeDays,
        },
        weights,
      );

      if (
        scoring.score === lead.score &&
        scoring.type === lead.type
      ) {
        continue;
      }

      await db.lead.update({
        where: { id: lead.id },
        data: {
          score: scoring.score,
          scoreBreakdown: scoring.breakdown as unknown as object,
          type: scoring.type as string,
          priority: scoring.priority as string,
          // Intentionally NOT updating lastActivityAt — that would reset decay.
        },
      });
      updated++;
    } catch (err) {
      logger.warn({ err, leadId: lead.id }, 'Failed to decay individual lead');
    }
  }

  logger.info({ jobId: job.id, scanned: candidates.length, updated }, 'Lead decay sweep complete');
}

export function startLeadDecayWorker(): ReturnType<typeof createWorker<LeadDecayJobData>> {
  const worker = createWorker<LeadDecayJobData>(QUEUE_NAMES.LEAD_DECAY, processDecay, 1);

  worker.on('completed', (job) => {
    logger.info({ jobId: job.id }, 'Lead decay job completed');
  });

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, error: err.message }, 'Lead decay job failed');
  });

  return worker;
}

/**
 * Schedule a daily lead-decay sweep at 03:00 UTC. One global job — the worker
 * iterates all tenants internally (cheaper than per-tenant schedulers for a
 * maintenance task that does mostly no-ops).
 */
export async function scheduleLeadDecay(): Promise<void> {
  const queue = getQueue(QUEUE_NAMES.LEAD_DECAY);

  await queue.upsertJobScheduler(
    'lead-decay-daily',
    { pattern: '0 3 * * *' }, // 03:00 UTC daily
    {
      name: 'lead-decay',
      data: {},
      opts: defaultJobOptions(),
    },
  );

  logger.info('Scheduled daily lead decay sweep at 03:00 UTC');
}

export async function triggerLeadDecay(cutoff?: string): Promise<string> {
  const queue = getQueue(QUEUE_NAMES.LEAD_DECAY);
  const job = await queue.add(
    'lead-decay-manual',
    cutoff ? { cutoff } : {},
    { ...defaultJobOptions(), jobId: `manual-lead-decay-${Date.now()}` },
  );
  return job.id ?? '';
}
