import crypto from 'node:crypto';
import pino from 'pino';
import { generateId } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { getRedis } from '../../config/redis.js';
import { encrypt, isEncrypted } from '../../lib/encryption.js';
import { AppError } from '../../lib/errors.js';
import { getEmailProvider } from '../email/email.module.js';
import { resolveEmailConfig } from '../email/resolve-email-config.js';
import { workspaceDeletionScheduledTemplate } from '../email/templates/index.js';
import {
  EmailConfigSchema,
  IntegrationsConfigSchema,
  ShippingConfigSchema,
  WooCommerceConfigSchema,
  type CreateTenantInput,
  type UpdateTenantInput,
} from './tenant.schema.js';

const logger = pino({ name: 'tenant-service' });

/** 7-day grace period before purge. Kept as a named constant so tests and the
 *  purge worker agree on the cutoff. */
export const TENANT_GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

export interface CreateTenantOptions {
  skipLegacyKey?: boolean;
}

export class TenantService {
  async create(input: CreateTenantInput, options?: CreateTenantOptions) {
    const db = getDatabase();

    const existing = await db.tenant.findUnique({ where: { slug: input.slug } });
    if (existing) {
      throw new AppError(`Tenant with slug "${input.slug}" already exists`, 409, 'TENANT_SLUG_EXISTS');
    }

    let apiKey: string | undefined;
    let apiKeyHash: string | undefined;

    if (!options?.skipLegacyKey) {
      apiKey = `cf_${crypto.randomBytes(32).toString('hex')}`;
      apiKeyHash = crypto.createHash('sha256').update(apiKey).digest('hex');
    }

    const tenant = await db.tenant.create({
      data: {
        id: generateId(),
        name: input.name,
        slug: input.slug,
        domain: input.domain,
        apiKey: apiKey ?? null,
        apiKeyHash: apiKeyHash ?? null,
      },
    });

    return { ...tenant, apiKey: apiKey ?? null };
  }

  async getById(id: string) {
    const db = getDatabase();

    const tenant = await db.tenant.findUnique({ where: { id } });

    if (!tenant) {
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }

    return tenant;
  }

  async list() {
    const db = getDatabase();
    return db.tenant.findMany({ orderBy: { createdAt: 'desc' } });
  }

  async update(id: string, input: UpdateTenantInput) {
    const db = getDatabase();

    const tenant = await db.tenant.findUnique({ where: { id } });
    if (!tenant) {
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }

    // Deep-merge settings and config so partial updates don't wipe existing keys
    const mergedSettings = input.settings
      ? { ...((tenant.settings as Record<string, unknown>) ?? {}), ...input.settings }
      : undefined;

    if (input.config && 'woocommerce' in input.config) {
      const parsed = WooCommerceConfigSchema.safeParse(input.config['woocommerce']);
      if (!parsed.success) {
        const message = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
        throw new AppError(`Invalid WooCommerce config: ${message}`, 400, 'INVALID_WOOCOMMERCE_CONFIG');
      }
    }

    if (input.config && 'integrations' in input.config) {
      const parsed = IntegrationsConfigSchema.safeParse(input.config['integrations']);
      if (!parsed.success) {
        const message = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
        throw new AppError(`Invalid integrations config: ${message}`, 400, 'INVALID_INTEGRATIONS_CONFIG');
      }
    }

    if (input.config && 'email' in input.config) {
      const parsed = EmailConfigSchema.safeParse(input.config['email']);
      if (!parsed.success) {
        const message = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
        throw new AppError(`Invalid email config: ${message}`, 400, 'INVALID_EMAIL_CONFIG');
      }
    }

    if (input.config && 'shipping' in input.config) {
      const parsed = ShippingConfigSchema.safeParse(input.config['shipping']);
      if (!parsed.success) {
        const message = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
        throw new AppError(`Invalid shipping config: ${message}`, 400, 'INVALID_SHIPPING_CONFIG');
      }
    }

    const mergedConfig = input.config
      ? deepMerge(
          (tenant.config as Record<string, unknown>) ?? {},
          encryptIntegrationSecrets(input.config as Record<string, unknown>),
        )
      : undefined;

    return db.tenant.update({
      where: { id },
      data: {
        name: input.name,
        domain: input.domain,
        settings: mergedSettings as object | undefined,
        config: mergedConfig as object | undefined,
      },
    });
  }

  /**
   * Owner-only soft-delete. Sets `deletedAt = now()`, invalidates every
   * non-owner session for the tenant (so admin/member/viewer sessions can't
   * linger), flushes the Redis cache of every publishable key for the tenant
   * (widget stops serving within the next request, not after 5 min TTL), and
   * sends a "scheduled for deletion" email to the owner with a restoration
   * link.
   *
   * Email failure is logged but does NOT revert the delete — if we already
   * wrote deletedAt and the owner's session is intact, they can recover from
   * the dashboard restoration banner even without the email.
   */
  async softDelete(
    id: string,
    actorUserId: string,
  ): Promise<{ id: string; deletedAt: Date; purgeAt: Date }> {
    const db = getDatabase();

    const tenant = await db.tenant.findUnique({ where: { id } });
    if (!tenant) {
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }
    if (tenant.deletedAt) {
      throw new AppError('Tenant is already soft-deleted', 409, 'TENANT_ALREADY_DELETED');
    }

    const now = new Date();
    const [updated] = await db.$transaction([
      db.tenant.update({ where: { id }, data: { deletedAt: now } }),
      // Invalidate every session EXCEPT the acting owner's so they can
      // reach the restoration banner / endpoint.
      db.refreshToken.deleteMany({
        where: {
          user: { tenantId: id },
          userId: { not: actorUserId },
        },
      }),
    ]);

    await this.invalidateApiKeyCache(id).catch((err) => {
      logger.warn({ err, tenantId: id }, 'tenant.soft_delete.cache_flush_failed');
    });

    const purgeAt = new Date(now.getTime() + TENANT_GRACE_PERIOD_MS);

    // Notify the owner. Failure is non-fatal — the tenant is already
    // soft-deleted; the owner can still restore from the dashboard banner
    // even if the email never arrives.
    await this.sendDeletionEmail(updated, actorUserId, purgeAt).catch((err) => {
      logger.warn({ err, tenantId: id }, 'tenant.soft_delete.email_failed');
    });

    logger.warn(
      { tenantId: id, slug: updated.slug, actorUserId, purgeAt: purgeAt.toISOString() },
      'tenant.soft_deleted',
    );

    return { id: updated.id, deletedAt: now, purgeAt };
  }

  /**
   * Clears the tenant's `deletedAt`. Idempotency: calling restore on a
   * non-deleted tenant is a 409, not a silent no-op — the caller's
   * expectation is "undo a prior delete," and we want to surface the mismatch.
   */
  async restore(id: string): Promise<{ id: string }> {
    const db = getDatabase();
    const tenant = await db.tenant.findUnique({ where: { id } });
    if (!tenant) {
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }
    if (!tenant.deletedAt) {
      throw new AppError('Tenant is not soft-deleted', 409, 'TENANT_NOT_DELETED');
    }

    await db.tenant.update({ where: { id }, data: { deletedAt: null } });
    await this.invalidateApiKeyCache(id).catch((err) => {
      logger.warn({ err, tenantId: id }, 'tenant.restore.cache_flush_failed');
    });

    logger.warn({ tenantId: id, slug: tenant.slug }, 'tenant.restored');
    return { id };
  }

  /**
   * Read-only status lookup used by the dashboard restoration banner and
   * post-delete landing page. Returns null when the tenant is active so
   * callers can render a "no banner" state without throwing.
   */
  async getDeletionStatus(
    id: string,
  ): Promise<{ deletedAt: Date; purgeAt: Date } | null> {
    const db = getDatabase();
    const tenant = await db.tenant.findUnique({
      where: { id },
      select: { deletedAt: true },
    });
    if (!tenant?.deletedAt) return null;
    return {
      deletedAt: tenant.deletedAt,
      purgeAt: new Date(tenant.deletedAt.getTime() + TENANT_GRACE_PERIOD_MS),
    };
  }

  /**
   * Irreversible hard delete — called only from the purge worker once the
   * grace period has elapsed. Prisma cascade rules on child tables
   * (conversations, leads, api keys, etc.) remove everything atomically.
   */
  async hardDelete(id: string): Promise<void> {
    const db = getDatabase();
    await db.tenant.delete({ where: { id } });
  }

  /**
   * Flush every cached Redis entry pointing at this tenant's API keys so the
   * next widget/chat request re-reads the tenant row from Postgres instead of
   * serving the 5-minute-cached copy. Used on soft-delete/restore and after
   * background config writes (e.g. WC status-label discovery) that must be
   * visible to the chat path immediately rather than after the cache TTL.
   * Scans by tenantId; O(keys per tenant).
   */
  async invalidateApiKeyCache(tenantId: string): Promise<void> {
    const db = getDatabase();
    const keys = await db.apiKey.findMany({
      where: { tenantId },
      select: { keyHash: true },
    });
    if (keys.length === 0) return;
    const redis = getRedis();
    const cacheKeys = keys.map((k) => `tenant:keyhash:${k.keyHash}`);
    await redis.del(...cacheKeys);
  }

  private async sendDeletionEmail(
    tenant: { id: string; name: string; slug: string; config: unknown },
    actorUserId: string,
    purgeAt: Date,
  ): Promise<void> {
    const db = getDatabase();
    // Notify every OWNER of the tenant so the deletion doesn't go unnoticed
    // if there are multiple owners. Actor's own email is included.
    void actorUserId;
    const owners = await db.user.findMany({
      where: { tenantId: tenant.id, role: 'owner' },
      select: { email: true, name: true },
    });
    if (owners.length === 0) return;

    const vars = {
      tenantName: tenant.name,
      purgeAtHuman: purgeAt.toUTCString(),
    };
    const sender = resolveEmailConfig(tenant, 'admin');
    const provider = getEmailProvider();

    await Promise.all(
      owners.map((o) =>
        provider
          .send({
            to: { email: o.email, name: o.name },
            from: sender.from,
            subject: workspaceDeletionScheduledTemplate.subject(vars),
            text: workspaceDeletionScheduledTemplate.text(vars),
            html: workspaceDeletionScheduledTemplate.html(vars),
            tags: [workspaceDeletionScheduledTemplate.id],
          })
          .catch((err) => {
            logger.warn(
              { err, tenantId: tenant.id, to: o.email },
              'tenant.soft_delete.email_send_failed',
            );
          }),
      ),
    );
  }

  async getWidgetConfig(tenantId: string) {
    const db = getDatabase();
    const tenant = await db.tenant.findUnique({ where: { id: tenantId } });

    if (!tenant) {
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }

    return tenant.config;
  }

  async updateWidgetConfig(tenantId: string, config: Record<string, unknown>) {
    const db = getDatabase();
    return db.tenant.update({
      where: { id: tenantId },
      data: { config: config as import('@prisma/client').Prisma.InputJsonValue },
    });
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Encrypt integration credentials in an inbound config patch before merge/persist.
 *
 * Idempotent: values already in ciphertext form (per isEncrypted) are left alone so
 * the migration script and normal update paths don't double-encrypt. Fields listed
 * in the TODO-301 plan that haven't landed yet (Shopify adminApiToken, HubSpot
 * privateAppToken, Slack webhookUrl, Zendesk apiToken) are added here as their
 * schemas go in.
 */
function encryptIntegrationSecrets(config: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = { ...config };

  const woo = result['woocommerce'];
  if (isPlainObject(woo) && typeof woo['consumerSecret'] === 'string') {
    const secret = woo['consumerSecret'];
    if (!isEncrypted(secret)) {
      result['woocommerce'] = { ...woo, consumerSecret: encrypt(secret) };
    }
  }

  const shipping = result['shipping'];
  if (isPlainObject(shipping) && typeof shipping['apiKey'] === 'string') {
    const apiKey = shipping['apiKey'];
    if (!isEncrypted(apiKey)) {
      result['shipping'] = { ...shipping, apiKey: encrypt(apiKey) };
    }
  }

  return result;
}

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  const result = { ...target };
  for (const key of Object.keys(source)) {
    if (isPlainObject(result[key]) && isPlainObject(source[key])) {
      result[key] = deepMerge(result[key] as Record<string, unknown>, source[key] as Record<string, unknown>);
    } else {
      result[key] = source[key];
    }
  }
  return result;
}
