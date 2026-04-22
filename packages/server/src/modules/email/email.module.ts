import pino from 'pino';

import { parseEnv } from '../../config/env.js';
import { BrevoEmailProvider } from './providers/brevo-email-provider.js';
import type { EmailProvider } from './providers/email-provider.js';
import { LogOnlyEmailProvider } from './providers/log-only-email-provider.js';
import { MockEmailProvider } from './providers/mock-email-provider.js';
import { SmtpEmailProvider } from './providers/smtp-email-provider.js';

const logger = pino({ name: 'email-module' });

let singleton: EmailProvider | null = null;

/**
 * Picks the right EmailProvider for the current env. Cached for the process
 * lifetime — callers always see the same instance so MockEmailProvider state
 * survives across service invocations during a single test run.
 *
 * Resolution order:
 *   1. NODE_ENV === 'test'                → MockEmailProvider
 *   2. BREVO_API_KEY                      → BrevoEmailProvider
 *   3. SMTP_HOST + SMTP_USER + SMTP_PASS  → SmtpEmailProvider
 *   4. otherwise                          → LogOnlyEmailProvider
 */
export function getEmailProvider(): EmailProvider {
  if (!singleton) {
    singleton = createEmailProvider();
  }
  return singleton;
}

export function createEmailProvider(): EmailProvider {
  const env = parseEnv();

  if (env.NODE_ENV === 'test') {
    return new MockEmailProvider();
  }

  if (env.BREVO_API_KEY) {
    logger.info('email.provider.selected: brevo');
    return new BrevoEmailProvider({ apiKey: env.BREVO_API_KEY });
  }

  if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) {
    logger.info({ host: env.SMTP_HOST }, 'email.provider.selected: smtp');
    return new SmtpEmailProvider({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
    });
  }

  logger.info(
    'email.provider.selected: log-only (no BREVO_API_KEY or SMTP config present)',
  );
  return new LogOnlyEmailProvider();
}

/** Replace the singleton (tests only). Also exposed so integration tests can
 *  install a MockEmailProvider deterministically. */
export function setEmailProvider(provider: EmailProvider): void {
  singleton = provider;
}

/** Clear the singleton (tests only). */
export function resetEmailProvider(): void {
  singleton = null;
}
