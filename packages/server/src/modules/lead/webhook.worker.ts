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

export async function processWebhookDelivery(job: Job<WebhookJobData>): Promise<void> {
  const { leadId, webhookUrl, lead } = job.data;
  const attempt = job.attemptsMade + 1;

  logger.info({ leadId, webhookUrl, attempt, jobId: job.id }, 'Processing webhook delivery');

  await validateOutboundUrl(webhookUrl);

  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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

  const db = getDatabase();
  await db.lead.update({
    where: { id: leadId },
    data: { webhookPushed: true },
  });

  logger.info({ leadId, jobId: job.id }, 'Webhook delivered successfully');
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

    if (attempt >= maxAttempts) {
      logger.error(
        {
          jobId: job?.id,
          leadId: job?.data.leadId,
          email: job?.data.lead.email,
          webhookUrl: job?.data.webhookUrl,
          error: err.message,
          attempts: attempt,
        },
        'Webhook delivery failed after all retries',
      );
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

  const job = await queue.add('webhook-delivery', data, {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 500 },
  });

  return job.id ?? '';
}
