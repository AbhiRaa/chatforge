import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { generateId } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { parseEnv } from '../../config/env.js';
import { ApiKeyService } from '../api-key/api-key.service.js';
import type { OnboardTenantInput } from './onboarding.schema.js';

export interface OnboardingResult {
  tenant: {
    id: string;
    name: string;
    slug: string;
    domain?: string | null;
  };
  keys: {
    publishable: { id: string; key: string; prefix: string };
    secret: { id: string; key: string; prefix: string };
  };
  admin: {
    email: string;
    name: string;
    password: string;
  };
  embedScript: string;
}

const SALT_ROUNDS = 12;

export class OnboardingService {
  private readonly apiKeyService = new ApiKeyService();

  async onboard(input: OnboardTenantInput): Promise<OnboardingResult> {
    const db = getDatabase();
    const env = parseEnv();

    // Check for duplicate slug
    const existing = await db.tenant.findUnique({ where: { slug: input.slug } });
    if (existing) {
      const error = new Error(`Tenant with slug "${input.slug}" already exists`);
      (error as Error & { statusCode?: number }).statusCode = 409;
      throw error;
    }

    const tenantId = generateId();

    // 1. Create tenant (no legacy apiKey)
    const tenant = await db.tenant.create({
      data: {
        id: tenantId,
        name: input.name,
        slug: input.slug,
        domain: input.domain,
        platform: input.platform ?? 'CUSTOM',
        siteUrl: input.siteUrl,
        config: (input.config as object) ?? {},
      },
    });

    // 2. Generate publishable + secret keys
    const pkResult = await this.apiKeyService.create({
      tenantId,
      type: 'publishable',
      label: 'Default Widget Key',
    });

    const skResult = await this.apiKeyService.create({
      tenantId,
      type: 'secret',
      label: 'Default API Key',
    });

    // 3. Create admin user
    const password = input.adminPassword ?? crypto.randomBytes(12).toString('base64url');
    const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

    await db.user.create({
      data: {
        id: generateId(),
        email: input.adminEmail,
        name: input.adminName,
        password: hashedPassword,
        role: 'owner',
        tenantId,
      },
    });

    // 4. Build embed script
    const widgetUrl = `${env.API_BASE_URL}/widget.js`;
    const embedScript = `<script src="${widgetUrl}" data-tenant="${pkResult.plaintext}"></script>`;

    return {
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        domain: tenant.domain,
      },
      keys: {
        publishable: {
          id: pkResult.key.id,
          key: pkResult.plaintext,
          prefix: pkResult.key.keyPrefix,
        },
        secret: {
          id: skResult.key.id,
          key: skResult.plaintext,
          prefix: skResult.key.keyPrefix,
        },
      },
      admin: {
        email: input.adminEmail,
        name: input.adminName,
        password,
      },
      embedScript,
    };
  }
}
