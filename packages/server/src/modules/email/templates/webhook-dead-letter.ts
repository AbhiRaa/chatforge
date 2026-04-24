import type { EmailTemplate } from './types.js';
import { escapeHtml } from './types.js';

export interface WebhookDeadLetterVars {
  leadId: string;
  webhookUrl: string;
  lastError: string;
  retryCount: number | null;
  lead: {
    name: string | null;
    email: string | null;
    phone: string | null;
    type: string | null;
    priority: string | null;
    score: number | null;
    createdAt: Date | null;
  };
}

function fmtField(label: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return `${label}: —`;
  return `${label}: ${String(value)}`;
}

/**
 * Admin-facing. Tenant owner gets a one-line summary + retry context so they
 * can either fix the webhook endpoint or replay the lead from the dashboard.
 * Stays ChatForge-branded (the recipient is always a ChatForge customer admin).
 */
export const webhookDeadLetterTemplate: EmailTemplate<WebhookDeadLetterVars> = {
  id: 'webhook-dead-letter',
  subject: () => 'Lead webhook delivery failed',
  text: (v) => {
    const createdAt = v.lead.createdAt ? v.lead.createdAt.toISOString() : null;
    return [
      `A webhook delivery for lead ${v.leadId} failed permanently after all retries.`,
      '',
      'Lead summary:',
      fmtField('Name', v.lead.name),
      fmtField('Email', v.lead.email),
      fmtField('Phone', v.lead.phone),
      fmtField('Type', v.lead.type),
      fmtField('Priority', v.lead.priority),
      fmtField('Score', v.lead.score),
      fmtField('Created', createdAt),
      '',
      fmtField('Webhook URL', v.webhookUrl),
      fmtField('Retry count', v.retryCount ?? '—'),
      fmtField('Last error', v.lastError),
      '',
      'Please check the tenant webhook config and consider replaying the lead.',
    ].join('\n');
  },
  html: (v) => {
    const createdAt = v.lead.createdAt ? v.lead.createdAt.toISOString() : '—';
    return `<!doctype html>
<html>
  <body style="font-family: sans-serif;">
    <h2>Lead webhook delivery failed</h2>
    <p>A webhook delivery for lead <code>${escapeHtml(v.leadId)}</code> failed permanently after all retries.</p>
    <h3>Lead summary</h3>
    <ul>
      <li>Name: ${escapeHtml(v.lead.name) || '—'}</li>
      <li>Email: ${escapeHtml(v.lead.email) || '—'}</li>
      <li>Phone: ${escapeHtml(v.lead.phone) || '—'}</li>
      <li>Type: ${escapeHtml(v.lead.type) || '—'}</li>
      <li>Priority: ${escapeHtml(v.lead.priority) || '—'}</li>
      <li>Score: ${escapeHtml(v.lead.score) || '—'}</li>
      <li>Created: ${escapeHtml(createdAt)}</li>
    </ul>
    <h3>Delivery details</h3>
    <ul>
      <li>Webhook URL: <code>${escapeHtml(v.webhookUrl)}</code></li>
      <li>Retry count: ${escapeHtml(v.retryCount ?? '—')}</li>
      <li>Last error: <code>${escapeHtml(v.lastError)}</code></li>
    </ul>
    <p>Please check the tenant webhook config and consider replaying the lead.</p>
  </body>
</html>`;
  },
};
