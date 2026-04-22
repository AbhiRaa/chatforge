import pino from 'pino';

import type { EmailProvider, SendEmailInput, SendEmailResult } from './email-provider.js';

const logger = pino({ name: 'log-only-email-provider' });

/**
 * LogOnlyEmailProvider — writes every send to the pino logger instead of
 * dispatching. Used in dev boxes with no SMTP and no Brevo key configured so
 * the server boots without emitting errors.
 *
 * Preserves the pre-TODO-107b behavior of `lib/email.ts` when SMTP was missing.
 */
export class LogOnlyEmailProvider implements EmailProvider {
  readonly name = 'log-only' as const;

  async send(input: SendEmailInput): Promise<SendEmailResult> {
    logger.info(
      {
        to: input.to.email,
        from: input.from.email,
        replyTo: input.replyTo?.email,
        subject: input.subject,
        tags: input.tags,
        // Truncate body so dev logs stay readable; full content lives in the caller.
        textPreview: input.text.slice(0, 200),
      },
      'email.log_only.would_send',
    );

    return {
      messageId: `log-only-${Date.now()}`,
      provider: this.name,
    };
  }
}
