import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import { getEmailProvider } from '../email/email.module.js';
import { resolveEmailConfig } from '../email/resolve-email-config.js';
import { webhookDeadLetterTemplate } from '../email/templates/index.js';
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

/**
 * Handles terminal webhook delivery failure by emailing the tenant owner.
 *
 * Swallows all errors (owner lookup, lead lookup, email send) and always logs.
 * Alerting must never crash the worker — the lead is already marked `dead` by
 * the time this runs; the email is a courtesy, not a correctness requirement.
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

    const tenant = await db.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) {
      logger.warn(
        { leadId, tenantId },
        'lead.webhook.dead: tenant not found, skipping alert email',
      );
      return;
    }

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

    const vars = {
      leadId,
      webhookUrl,
      lastError,
      retryCount: retryCount ?? null,
      lead: {
        name: lead?.name ?? null,
        email: lead?.email ?? email ?? null,
        phone: lead?.phone ?? null,
        type: lead?.type ?? null,
        priority: lead?.priority ?? null,
        score: lead?.score ?? null,
        createdAt: lead?.createdAt ?? null,
      },
    };

    const sender = resolveEmailConfig(tenant, 'admin');

    await getEmailProvider().send({
      to: { email: owner.email, name: owner.name },
      from: sender.from,
      subject: webhookDeadLetterTemplate.subject(vars),
      text: webhookDeadLetterTemplate.text(vars),
      html: webhookDeadLetterTemplate.html(vars),
      tags: [webhookDeadLetterTemplate.id],
    });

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
