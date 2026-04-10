import crypto from 'node:crypto';
import { generateId } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import type { CreateTenantInput, UpdateTenantInput } from './tenant.schema.js';

export interface CreateTenantOptions {
  skipLegacyKey?: boolean;
}

export class TenantService {
  async create(input: CreateTenantInput, options?: CreateTenantOptions) {
    const db = getDatabase();

    const existing = await db.tenant.findUnique({ where: { slug: input.slug } });
    if (existing) {
      const error = new Error(`Tenant with slug "${input.slug}" already exists`);
      (error as Error & { statusCode?: number }).statusCode = 409;
      throw error;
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
      const error = new Error('Tenant not found');
      (error as Error & { statusCode?: number }).statusCode = 404;
      throw error;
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
      const error = new Error('Tenant not found');
      (error as Error & { statusCode?: number }).statusCode = 404;
      throw error;
    }

    return db.tenant.update({
      where: { id },
      data: {
        name: input.name,
        domain: input.domain,
        settings: input.settings as object | undefined,
        config: input.config as object | undefined,
      },
    });
  }

  async delete(id: string) {
    const db = getDatabase();

    const tenant = await db.tenant.findUnique({ where: { id } });
    if (!tenant) {
      const error = new Error('Tenant not found');
      (error as Error & { statusCode?: number }).statusCode = 404;
      throw error;
    }

    await db.tenant.delete({ where: { id } });
  }

  async getWidgetConfig(tenantId: string) {
    const db = getDatabase();
    const tenant = await db.tenant.findUnique({ where: { id: tenantId } });

    if (!tenant) {
      const error = new Error('Tenant not found');
      (error as Error & { statusCode?: number }).statusCode = 404;
      throw error;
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
