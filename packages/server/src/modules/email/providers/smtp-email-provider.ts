import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import pino from 'pino';

import type { EmailProvider, SendEmailInput, SendEmailResult } from './email-provider.js';

const logger = pino({ name: 'smtp-email-provider' });

export interface SmtpEmailProviderOptions {
  host: string;
  port: number;
  user: string;
  pass: string;
  /** Inject a pre-built transporter (used by tests). */
  transporter?: Transporter;
}

/**
 * SmtpEmailProvider — wraps Nodemailer around generic SMTP.
 *
 * Used when BREVO_API_KEY is missing but SMTP_* vars are set (local dev with
 * Mailpit / tenants with BYO SMTP). Preserves the original
 * `packages/server/src/lib/email.ts` behavior — same host/port/auth contract.
 */
export class SmtpEmailProvider implements EmailProvider {
  readonly name = 'smtp' as const;

  private readonly transporter: Transporter;

  constructor(opts: SmtpEmailProviderOptions) {
    if (opts.transporter) {
      this.transporter = opts.transporter;
    } else {
      this.transporter = nodemailer.createTransport({
        host: opts.host,
        port: opts.port,
        secure: opts.port === 465,
        auth: {
          user: opts.user,
          pass: opts.pass,
        },
      });
    }
  }

  async send(input: SendEmailInput): Promise<SendEmailResult> {
    // Nodemailer accepts the RFC 5322 `"Name" <email>` form in `from`/`to`/`replyTo`.
    const from = formatAddress(input.from);
    const to = formatAddress(input.to);
    const replyTo = input.replyTo ? formatAddress(input.replyTo) : undefined;

    const info = await this.transporter.sendMail({
      from,
      to,
      replyTo,
      subject: input.subject,
      text: input.text,
      html: input.html,
      headers: input.headers,
    });

    logger.info(
      { to: input.to.email, subject: input.subject, messageId: info.messageId },
      'smtp.send.success',
    );

    return {
      messageId: info.messageId ?? `smtp-${Date.now()}`,
      provider: this.name,
    };
  }
}

function formatAddress(addr: { email: string; name?: string }): string {
  if (!addr.name) return addr.email;
  // Escape double quotes inside the display name to keep the header well-formed.
  const safeName = addr.name.replace(/"/g, '\\"');
  return `"${safeName}" <${addr.email}>`;
}
