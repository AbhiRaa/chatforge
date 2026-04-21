import crypto from 'node:crypto';
import { generateId } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { encrypt, isEncrypted } from '../../lib/encryption.js';
import { AppError } from '../../lib/errors.js';
import {
  IntegrationsConfigSchema,
  WooCommerceConfigSchema,
  type CreateTenantInput,
  type UpdateTenantInput,
} from './tenant.schema.js';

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

  async delete(id: string) {
    const db = getDatabase();

    const tenant = await db.tenant.findUnique({ where: { id } });
    if (!tenant) {
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }

    await db.tenant.delete({ where: { id } });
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
