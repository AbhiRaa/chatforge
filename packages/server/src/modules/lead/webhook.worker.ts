import type { Job } from 'bullmq';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import { validateOutboundUrl } from '../../lib/url-guard.js';
import { getQueue, createWorker, QUEUE_NAMES } from '../../lib/queue/index.js';

const logger = pino({ name: 'webhook-worker' });

export interface WebhookJobData {
  leadId: string;
  webhookUrl: string;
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
}

type OnDeadHook = (lead: DeadLeadInfo) => void;

let onDeadHook: OnDeadHook = () => {};

export function setOnDeadHook(fn: OnDeadHook): void {
  onDeadHook = fn;
}

export async function processWebhookDelivery(job: Job<WebhookJobData>): Promise<void> {
  const { leadId, webhookUrl, lead } = job.data;
  const attempt = job.attemptsMade + 1;
  const db = getDatabase();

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

    logger.info({ leadId, jobId: job.id }, 'Webhook delivered successfully');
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
        try {
          await db.lead.update({
            where: { id: leadId },
            data: {
              webhookStatus: 'dead',
              webhookLastError: errMessage,
            },
          });
        } catch (updateErr) {
          logger.warn({ leadId, err: updateErr }, 'Failed to mark lead as dead');
        }
        try {
          onDeadHook({
            id: leadId,
            email: job.data.lead.email,
            webhookUrl: job.data.webhookUrl,
            lastError: errMessage,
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

  const job = await queue.add('webhook-delivery', data, {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 500 },
  });

  return job.id ?? '';
}
