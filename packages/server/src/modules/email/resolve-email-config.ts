import { parseEnv } from '../../config/env.js';
import type { EmailConfigInput } from '../tenant/tenant.schema.js';
import type { EmailAddress } from './providers/email-provider.js';

/**
 * Minimal Tenant shape consumed by resolveEmailConfig. Deliberately narrow
 * so the helper doesn't force Prisma types into test fixtures.
 */
export interface ResolveTenantShape {
  name: string;
  slug: string;
  config: unknown;
}

export interface ResolvedEmailConfig {
  from: EmailAddress & { name: string };
  replyTo?: EmailAddress;
}

export type EmailKind = 'admin' | 'end-user';

/**
 * Resolve the sender/reply-to pair for an outbound email.
 *
 * **admin** kind: password reset, dead-letter alert, workspace deletion
 * notices. These emails are about the ChatForge service itself — recipient is
 * always a ChatForge customer admin. Stays ChatForge-branded. Tenant email
 * config is ignored for this kind.
 *
 * **end-user** kind: team invites today; lead confirmations later. These
 * emails appear in an end user's inbox (an invitee, a visitor). They MUST NOT
 * leak the ChatForge brand — Rule 2. `from.email` uses a tenant-scoped local
 * part on the ChatForge-controlled sending domain so we avoid per-tenant
 * sender verification with Brevo; the tenant can set their own `replyTo` on
 * their domain to receive actual replies.
 */
export function resolveEmailConfig(
  tenant: ResolveTenantShape,
  kind: EmailKind,
): ResolvedEmailConfig {
  const env = parseEnv();

  if (kind === 'admin') {
    return {
      from: { email: env.EMAIL_FROM_ADDRESS, name: 'ChatForge' },
      // Admin emails come from a no-reply-style address; no tenant reply-to.
      replyTo: undefined,
    };
  }

  const emailConfig = extractEmailConfig(tenant.config);
  const senderName = emailConfig?.senderName ?? tenant.name;
  const localPart = sanitizeLocalPart(tenant.slug);

  return {
    from: {
      email: `${localPart}@${env.EMAIL_DOMAIN}`,
      name: senderName,
    },
    replyTo: emailConfig?.replyTo ? { email: emailConfig.replyTo } : undefined,
  };
}

function extractEmailConfig(config: unknown): EmailConfigInput | undefined {
  if (!config || typeof config !== 'object') return undefined;
  const raw = (config as Record<string, unknown>)['email'];
  if (!raw || typeof raw !== 'object') return undefined;
  // Trust that tenant.service validated the shape on write; narrow on read.
  return raw as EmailConfigInput;
}

/**
 * Collapse anything outside `[a-z0-9_-]` to a dash so the local part is always
 * RFC-compatible even if a future tenant slug ever grows looser than the
 * current `/^[a-z0-9-]+$/` regex at creation time.
 */
function sanitizeLocalPart(slug: string): string {
  const sanitized = slug.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  return sanitized.length === 0 ? 'tenant' : sanitized;
}
