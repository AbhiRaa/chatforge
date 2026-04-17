import crypto from 'node:crypto';
import { generateId } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { AppError } from '../../lib/errors.js';
import type { CreateApiKeyInput } from './api-key.schema.js';

export interface ApiKeyRecord {
  id: string;
  tenantId: string;
  type: 'publishable' | 'secret';
  keyPrefix: string;
  label: string | null;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export interface CreateApiKeyResult {
  key: ApiKeyRecord;
  plaintext: string;
}

export class ApiKeyService {
  generateKey(type: 'publishable' | 'secret'): { plaintext: string; keyPrefix: string; keyHash: string } {
    const prefix = type === 'publishable' ? 'pk_' : 'sk_';
    const raw = crypto.randomBytes(32).toString('hex');
    const plaintext = prefix + raw;
    const keyPrefix = plaintext.slice(0, 10);
    const keyHash = crypto.createHash('sha256').update(plaintext).digest('hex');
    return { plaintext, keyPrefix, keyHash };
  }

  async create(input: CreateApiKeyInput): Promise<CreateApiKeyResult> {
    const db = getDatabase();
    const { plaintext, keyPrefix, keyHash } = this.generateKey(input.type);

    const record = await db.apiKey.create({
      data: {
        id: generateId(),
        tenantId: input.tenantId,
        type: input.type,
        keyPrefix,
        keyHash,
        label: input.label ?? null,
      },
    });

    return {
      key: {
        id: record.id,
        tenantId: record.tenantId,
        type: record.type as 'publishable' | 'secret',
        keyPrefix: record.keyPrefix,
        label: record.label,
        lastUsedAt: record.lastUsedAt,
        createdAt: record.createdAt,
      },
      plaintext,
    };
  }

  async listByTenant(tenantId: string): Promise<ApiKeyRecord[]> {
    const db = getDatabase();

    return db.apiKey.findMany({
      where: { tenantId, revokedAt: null },
      select: {
        id: true,
        tenantId: true,
        type: true,
        keyPrefix: true,
        label: true,
        lastUsedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    }) as Promise<ApiKeyRecord[]>;
  }

  async revoke(tenantId: string, keyId: string): Promise<void> {
    const db = getDatabase();

    const key = await db.apiKey.findFirst({
      where: { id: keyId, tenantId, revokedAt: null },
    });

    if (!key) {
      throw new AppError('API key not found', 404, 'API_KEY_NOT_FOUND');
    }

    await db.apiKey.update({
      where: { id: keyId },
      data: { revokedAt: new Date() },
    });
  }

  async updateLabel(
    tenantId: string,
    keyId: string,
    label: string | null,
  ): Promise<ApiKeyRecord> {
    const db = getDatabase();

    const key = await db.apiKey.findFirst({
      where: { id: keyId, tenantId, revokedAt: null },
    });

    if (!key) {
      throw new AppError('API key not found', 404, 'API_KEY_NOT_FOUND');
    }

    const updated = await db.apiKey.update({
      where: { id: keyId },
      data: { label: label && label.length > 0 ? label : null },
      select: {
        id: true,
        tenantId: true,
        type: true,
        keyPrefix: true,
        label: true,
        lastUsedAt: true,
        createdAt: true,
      },
    });

    return updated as ApiKeyRecord;
  }

  async rotate(tenantId: string, keyId: string): Promise<CreateApiKeyResult> {
    const db = getDatabase();

    const oldKey = await db.apiKey.findFirst({
      where: { id: keyId, tenantId, revokedAt: null },
    });

    if (!oldKey) {
      throw new AppError('API key not found', 404, 'API_KEY_NOT_FOUND');
    }

    await db.apiKey.update({
      where: { id: keyId },
      data: { revokedAt: new Date() },
    });

    return this.create({
      tenantId,
      type: oldKey.type as 'publishable' | 'secret',
      label: oldKey.label ?? undefined,
    });
  }

  async resolveByHash(
    keyHash: string,
  ): Promise<{ tenantId: string; type: 'publishable' | 'secret'; tenant: unknown } | null> {
    const db = getDatabase();

    const record = await db.apiKey.findUnique({
      where: { keyHash },
      include: { tenant: true },
    });

    if (!record || record.revokedAt) {
      return null;
    }

    // Fire-and-forget lastUsedAt update
    db.apiKey
      .update({ where: { id: record.id }, data: { lastUsedAt: new Date() } })
      .catch(() => {});

    return {
      tenantId: record.tenantId,
      type: record.type as 'publishable' | 'secret',
      tenant: record.tenant,
    };
  }

  static hashKey(plaintext: string): string {
    return crypto.createHash('sha256').update(plaintext).digest('hex');
  }
}
