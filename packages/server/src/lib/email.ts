import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import pino from 'pino';
import { parseEnv } from '../config/env.js';

const logger = pino({ name: 'email' });

export interface EmailOptions {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (transporter) return transporter;

  const env = parseEnv();
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) {
    return null;
  }

  transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
    },
  });

  return transporter;
}

export async function sendEmail(options: EmailOptions): Promise<void> {
  const env = parseEnv();
  const transport = getTransporter();

  if (!transport) {
    logger.info(
      {
        to: options.to,
        subject: options.subject,
        text: options.text,
      },
      'SMTP not configured — email logged instead of sent',
    );
    return;
  }

  await transport.sendMail({
    from: env.SMTP_FROM,
    to: options.to,
    subject: options.subject,
    text: options.text,
    html: options.html,
  });

  logger.info({ to: options.to, subject: options.subject }, 'Email sent');
}

/** Reset transporter (for testing). */
export function resetTransporter(): void {
  transporter = null;
}
