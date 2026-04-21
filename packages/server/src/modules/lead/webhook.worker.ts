import type { Job } from 'bullmq';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import { validateOutboundUrl } from '../../lib/url-guard.js';
import { getQueue, createWorker, QUEUE_NAMES } from '../../lib/queue/index.js';
import { leadWebhookDeliveryDuration } from '../../middleware/metrics.js';
import { resolveWebhookSource } from '../tenant/resolvers.js';

const logger = pino({ name: 'webhook-worker' });

export interface WebhookJobData {
  leadId: string;
  webhookUrl: string;
  /** Stamped by `enqueueWebhook` — used to measure end-to-end delivery latency. */
  enqueuedAt?: number;
  lead: {
    id: string;
    email: string | null;
    name: string | null;
    organization?: string | null;
    phone: string | null;
    interestedProduct: string | null;
    type?: string;
    priority?: string;
    tags?: string[];
    productInterests?: string[];
    visitorId?: string | null;
    score?: number;
    scoreBreakdown?: unknown;
  };
}

export interface DeadLeadInfo {
  id: string;
  tenantId?: string;
  email: string | null;
  webhookUrl: string;
  lastError: string;
  retryCount?: number;
}

type OnDeadHook = (lead: DeadLeadInfo) => void;

let onDeadHook: OnDeadHook = () => {};

export function setOnDeadHook(fn: OnDeadHook): void {
  onDeadHook = fn;
}

export async function processWebhookDelivery(job: Job<WebhookJobData>): Promise<void> {
  const { leadId, webhookUrl, lead, enqueuedAt } = job.data;
  const attempt = job.attemptsMade + 1;
  const db = getDatabase();
  // Fetched once upfront: we need tenant.config for source-name resolution on
  // the POST path, and tenantId for the terminal-outcome metrics. The lookup
  // is best-effort — if it fails, we continue without branding the payload.
  let tenantId: string = 'unknown';
  let webhookSource: string | undefined;
  try {
    const row = await db.lead.findUnique({
      where: { id: leadId },
      select: { tenantId: true, tenant: { select: { config: true } } },
    });
    if (row) {
      tenantId = row.tenantId;
      webhookSource = resolveWebhookSource(row.tenant.config);
    }
  } catch (err) {
    logger.warn({ leadId, err }, 'Failed to load tenant for webhook source resolution');
  }

  logger.info({ leadId, webhookUrl, attempt, jobId: job.id }, 'Processing webhook delivery');

  // Transition to queued at start of processing (covers retries re-entering).
  try {
    await db.lead.update({
      where: { id: leadId },
      data: {
        webhookStatus: 'queued',
        webhookRetryCount: attempt - 1,
        webhookLastAttemptAt: new Date(),
      },
    });
  } catch (err) {
    logger.warn({ leadId, err }, 'Failed to mark lead as queued before webhook POST');
  }

  try {
    await validateOutboundUrl(webhookUrl);

    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': `lead-${leadId}-${job.attemptsMade}`,
      },
      body: JSON.stringify({
        event: 'lead_captured',
        // `source` is stamped only when the tenant has configured
        // `config.integrations.webhookSourceName`. Keeping it absent by default
        // preserves the exact payload shape existing receivers expect.
        ...(webhookSource ? { source: webhookSource } : {}),
        lead: {
          id: lead.id,
          email: lead.email,
          name: lead.name,
          organization: lead.organization,
          phone: lead.phone,
          interestedProduct: lead.interestedProduct,
          type: lead.type,
          priority: lead.priority,
          tags: lead.tags,
          productInterests: lead.productInterests,
          visitorId: lead.visitorId,
          score: lead.score,
          scoreBreakdown: lead.scoreBreakdown,
        },
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      throw new Error(`Webhook returned HTTP ${response.status}`);
    }

    await db.lead.update({
      where: { id: leadId },
      data: {
        webhookStatus: 'delivered',
        webhookLastError: null,
      },
    });

    // Observe end-to-end delivery latency on the terminal `delivered` branch.
    if (enqueuedAt) {
      const durationSec = Math.max(0, (Date.now() - enqueuedAt) / 1000);
      leadWebhookDeliveryDuration.observe(
        { tenant_id: tenantId, outcome: 'delivered' },
        durationSec,
      );
    }

    logger.info(
      { leadId, jobId: job.id, webhookUrl },
      'lead.webhook.delivered',
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    try {
      await db.lead.update({
        where: { id: leadId },
        data: {
          webhookStatus: 'failed_retrying',
          webhookLastError: message,
          webhookRetryCount: attempt,
        },
      });
    } catch (updateErr) {
      logger.warn({ leadId, err: updateErr }, 'Failed to mark lead as failed_retrying');
    }
    throw err;
  }
}

export function startWebhookWorker(): ReturnType<typeof createWorker<WebhookJobData>> {
  const worker = createWorker<WebhookJobData>(
    QUEUE_NAMES.WEBHOOK,
    processWebhookDelivery,
    2,
  );

  worker.on('completed', (job) => {
    logger.info({ jobId: job.id, leadId: job.data.leadId }, 'Webhook job completed');
  });

  worker.on('failed', (job, err) => {
    const attempt = job?.attemptsMade ?? 0;
    const maxAttempts = 3;

    if (job && attempt >= maxAttempts) {
      const leadId = job.data.leadId;
      const errMessage = err.message;
      logger.error(
        {
          jobId: job.id,
          leadId,
          email: job.data.lead.email,
          webhookUrl: job.data.webhookUrl,
          error: errMessage,
          attempts: attempt,
        },
        'Webhook delivery failed after all retries',
      );

      // Terminal failure — mark dead and invoke escalation hook.
      void (async () => {
        const db = getDatabase();
        let tenantId: string | undefined;
        try {
          const updated = await db.lead.update({
            where: { id: leadId },
            data: {
              webhookStatus: 'dead',
              webhookLastError: errMessage,
            },
            select: { tenantId: true },
          });
          tenantId = updated.tenantId;
        } catch (updateErr) {
          logger.warn({ leadId, err: updateErr }, 'Failed to mark lead as dead');
          // Fall back to a direct lookup so metric/hook still get a tenant_id.
          try {
            const row = await db.lead.findUnique({
              where: { id: leadId },
              select: { tenantId: true },
            });
            tenantId = row?.tenantId;
          } catch {
            // leave tenantId undefined
          }
        }

        // Observe end-to-end dead-state latency before firing the hook so the
        // metric lands even if the hook throws.
        const enq = job.data.enqueuedAt;
        if (enq) {
          const durationSec = Math.max(0, (Date.now() - enq) / 1000);
          leadWebhookDeliveryDuration.observe(
            { tenant_id: tenantId ?? 'unknown', outcome: 'dead' },
            durationSec,
          );
        }

        try {
          onDeadHook({
            id: leadId,
            tenantId,
            email: job.data.lead.email,
            webhookUrl: job.data.webhookUrl,
            lastError: errMessage,
            retryCount: attempt,
          });
        } catch (hookErr) {
          logger.warn({ leadId, err: hookErr }, 'onDeadHook threw');
        }
      })();
    } else {
      logger.warn(
        {
          jobId: job?.id,
          leadId: job?.data.leadId,
          error: err.message,
          attempt,
          maxAttempts,
        },
        'Webhook delivery attempt failed, will retry',
      );
    }
  });

  return worker;
}

export async function enqueueWebhook(data: WebhookJobData): Promise<string> {
  const queue = getQueue(QUEUE_NAMES.WEBHOOK);

  // Mark lead as queued before pushing job so UI reflects intent immediately.
  try {
    const db = getDatabase();
    await db.lead.update({
      where: { id: data.leadId },
      data: {
        webhookStatus: 'queued',
        webhookLastAttemptAt: new Date(),
        webhookLastError: null,
      },
    });
  } catch (err) {
    logger.warn({ leadId: data.leadId, err }, 'Failed to mark lead as queued on enqueue');
  }

  const enrichedData: WebhookJobData = {
    ...data,
    enqueuedAt: data.enqueuedAt ?? Date.now(),
  };

  const job = await queue.add('webhook-delivery', enrichedData, {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 500 },
  });

  return job.id ?? '';
}
