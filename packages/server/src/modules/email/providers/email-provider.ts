/**
 * EmailProvider — vendor-agnostic interface for transactional email delivery.
 *
 * Brevo is the primary implementation in prod. SMTP wraps the legacy Nodemailer
 * transport for BYO-SMTP dev setups. MockEmailProvider drives tests. LogOnly
 * falls through when nothing is configured so dev boxes boot cleanly.
 *
 * The interface stays minimal on purpose — templating, per-tenant resolution,
 * and callers' retry semantics live outside the provider. The provider is only
 * responsible for the network call.
 */
export interface EmailProvider {
  readonly name: 'brevo' | 'smtp' | 'mock' | 'log-only';
  send(input: SendEmailInput): Promise<SendEmailResult>;
}

export interface EmailAddress {
  email: string;
  name?: string;
}

export interface SendEmailInput {
  to: EmailAddress;
  from: EmailAddress & { name: string };
  replyTo?: EmailAddress;
  subject: string;
  html: string;
  text: string;
  /** Provider-side analytics tags (Brevo supports this natively; others ignore). */
  tags?: string[];
  /** Extra headers for the outgoing message (e.g. `List-Unsubscribe`). */
  headers?: Record<string, string>;
}

export interface SendEmailResult {
  /** Provider-assigned identifier for the send. Useful for logs/support traces. */
  messageId: string;
  provider: EmailProvider['name'];
}
