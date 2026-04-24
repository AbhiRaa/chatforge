import type { Prisma } from '@prisma/client';

type ConfigLike = Prisma.JsonValue | Record<string, unknown> | null | undefined;

/**
 * Resolve the `source` string a tenant wants stamped onto outbound webhook
 * payloads. Returns `undefined` when the tenant has not opted in, so callers
 * preserve the legacy "no `source` field" payload shape for backward compat.
 *
 * Preference order: tenant.config.integrations.webhookSourceName → undefined.
 * The slug is deliberately NOT used as a fallback — emitting a `source` field
 * where there was none before could break tenant webhook receivers that pin
 * on the exact payload shape. See docs/design/email-webhook-audit.md.
 */
export function resolveWebhookSource(config: ConfigLike): string | undefined {
  if (!isPlainObject(config)) return undefined;
  const integrations = config['integrations'];
  if (!isPlainObject(integrations)) return undefined;
  const source = integrations['webhookSourceName'];
  if (typeof source !== 'string') return undefined;
  const trimmed = source.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
