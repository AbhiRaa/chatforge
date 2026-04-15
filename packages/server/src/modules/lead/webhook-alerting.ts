import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import { sendEmail } from '../../lib/email.js';
import { leadWebhookDeadTotal } from '../../middleware/metrics.js';

const logger = pino({ name: 'webhook-alerting' });

export interface WebhookDeadAlertInput {
  leadId: string;
  tenantId: string;
  email: string | null;
  webhookUrl: string;
  lastError: string;
  retryCount?: number;
}

function fmtField(label: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return `${label}: —`;
  return `${label}: ${String(value)}`;
}

function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '—';
  const s = String(value);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Handles terminal webhook delivery failure by emailing the tenant owner.
 *
 * Swallows all errors (owner lookup, lead lookup, SMTP send) and always logs.
 * Alerting must never crash the worker — the lead is already marked `dead` by
 * the time this runs.
 */
export async function webhookDeadAlertHandler(
  input: WebhookDeadAlertInput,
): Promise<void> {
  const { leadId, tenantId, email, webhookUrl, lastError, retryCount } = input;

  // Metric: bump first so we record dead-state regardless of mail outcome.
  try {
    leadWebhookDeadTotal.inc({ tenant_id: tenantId });
  } catch (err) {
    logger.error({ err, leadId, tenantId }, 'lead.webhook.dead metric inc failed');
  }

  logger.error(
    { leadId, tenantId, email, webhookUrl, lastError, retryCount },
    'lead.webhook.dead',
  );

  try {
    const db = getDatabase();

    const owner = await db.user.findFirst({
      where: { tenantId, role: 'owner' },
      select: { email: true, name: true },
    });

    if (!owner?.email) {
      logger.warn(
        { leadId, tenantId },
        'lead.webhook.dead: no tenant owner found, skipping alert email',
      );
      return;
    }

    const lead = await db.lead.findUnique({
      where: { id: leadId },
      select: {
        name: true,
        email: true,
        phone: true,
        type: true,
        priority: true,
        score: true,
        createdAt: true,
      },
    });

    const subject = 'Lead webhook delivery failed';

    const leadSummaryLines = [
      fmtField('Name', lead?.name),
      fmtField('Email', lead?.email ?? email),
      fmtField('Phone', lead?.phone),
      fmtField('Type', lead?.type),
      fmtField('Priority', lead?.priority),
      fmtField('Score', lead?.score),
      fmtField('Created', lead?.createdAt?.toISOString()),
    ];

    const text = [
      `A webhook delivery for lead ${leadId} failed permanently after all retries.`,
      '',
      'Lead summary:',
      ...leadSummaryLines,
      '',
      fmtField('Webhook URL', webhookUrl),
      fmtField('Retry count', retryCount ?? '—'),
      fmtField('Last error', lastError),
      '',
      'Please check the tenant webhook config and consider replaying the lead.',
    ].join('\n');

    const html = `
<!doctype html>
<html>
  <body style="font-family: sans-serif;">
    <h2>Lead webhook delivery failed</h2>
    <p>A webhook delivery for lead <code>${escapeHtml(leadId)}</code> failed permanently after all retries.</p>
    <h3>Lead summary</h3>
    <ul>
      <li>Name: ${escapeHtml(lead?.name)}</li>
      <li>Email: ${escapeHtml(lead?.email ?? email)}</li>
      <li>Phone: ${escapeHtml(lead?.phone)}</li>
      <li>Type: ${escapeHtml(lead?.type)}</li>
      <li>Priority: ${escapeHtml(lead?.priority)}</li>
      <li>Score: ${escapeHtml(lead?.score)}</li>
      <li>Created: ${escapeHtml(lead?.createdAt?.toISOString())}</li>
    </ul>
    <h3>Delivery details</h3>
    <ul>
      <li>Webhook URL: <code>${escapeHtml(webhookUrl)}</code></li>
      <li>Retry count: ${escapeHtml(retryCount ?? '—')}</li>
      <li>Last error: <code>${escapeHtml(lastError)}</code></li>
    </ul>
    <p>Please check the tenant webhook config and consider replaying the lead.</p>
  </body>
</html>`.trim();

    await sendEmail({ to: owner.email, subject, text, html });

    logger.info(
      { leadId, tenantId, to: owner.email },
      'lead.webhook.dead alert email dispatched',
    );
  } catch (err) {
    // Never throw — alerting path must not crash the worker.
    logger.error(
      { err, leadId, tenantId },
      'lead.webhook.dead alert handler failed',
    );
  }
}
