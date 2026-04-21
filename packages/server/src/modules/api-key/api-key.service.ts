import crypto from 'node:crypto';
import { generateId } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { AppError } from '../../lib/errors.js';
import {
  computeExpiresAt,
  type CreateApiKeyInput,
  type ExpiryPreset,
  type UpdateApiKeyInput,
} from './api-key.schema.js';

export interface ApiKeyRecord {
  id: string;
  tenantId: string;
  type: 'publishable' | 'secret';
  keyPrefix: string;
  label: string | null;
  allowedOrigins: string[];
  expiresAt: Date | null;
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

    // Secret keys are server-to-server — origin header isn't a meaningful guard
    // (curl/SDK calls don't send one we can trust). Silently drop any supplied
    // origins for sk_ keys so misconfig doesn't soft-brick them.
    const allowedOrigins = input.type === 'publishable' ? (input.allowedOrigins ?? []) : [];
    const expiresAt = computeExpiresAt(input.expiry ?? 'never');

    const record = await db.apiKey.create({
      data: {
        id: generateId(),
        tenantId: input.tenantId,
        type: input.type,
        keyPrefix,
        keyHash,
        label: input.label ?? null,
        allowedOrigins,
        expiresAt,
      },
    });

    return {
      key: toRecord(record),
      plaintext,
    };
  }

  async listByTenant(tenantId: string): Promise<ApiKeyRecord[]> {
    const db = getDatabase();

    const rows = await db.apiKey.findMany({
      where: { tenantId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toRecord);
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
    return this.update(tenantId, keyId, { label });
  }

  async update(
    tenantId: string,
    keyId: string,
    input: UpdateApiKeyInput,
  ): Promise<ApiKeyRecord> {
    const db = getDatabase();

    const key = await db.apiKey.findFirst({
      where: { id: keyId, tenantId, revokedAt: null },
    });

    if (!key) {
      throw new AppError('API key not found', 404, 'API_KEY_NOT_FOUND');
    }

    const data: {
      label?: string | null;
      allowedOrigins?: string[];
      expiresAt?: Date | null;
    } = {};

    if (input.label !== undefined) {
      data.label = input.label && input.label.length > 0 ? input.label : null;
    }
    if (input.allowedOrigins !== undefined) {
      // sk_ keys never carry origin restrictions.
      data.allowedOrigins = key.type === 'publishable' ? input.allowedOrigins : [];
    }
    if (input.expiry !== undefined) {
      data.expiresAt = computeExpiresAt(input.expiry as ExpiryPreset);
    }

    const updated = await db.apiKey.update({
      where: { id: keyId },
      data,
    });

    return toRecord(updated);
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

    // Rotation preserves origin restrictions and expiry semantics by default:
    // expiresAt resets from "now + original window" — a rotated 90-day key
    // gets another 90 days. Origins carry over verbatim.
    const expiryPreset = derivePresetFromInterval(oldKey.createdAt, oldKey.expiresAt);

    const { plaintext, keyPrefix, keyHash } = this.generateKey(
      oldKey.type as 'publishable' | 'secret',
    );
    const record = await db.apiKey.create({
      data: {
        id: generateId(),
        tenantId,
        type: oldKey.type,
        keyPrefix,
        keyHash,
        label: oldKey.label ?? null,
        allowedOrigins: oldKey.allowedOrigins ?? [],
        expiresAt: computeExpiresAt(expiryPreset),
      },
    });

    return { key: toRecord(record), plaintext };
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

function toRecord(row: {
  id: string;
  tenantId: string;
  type: string;
  keyPrefix: string;
  label: string | null;
  allowedOrigins: string[];
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
}): ApiKeyRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    type: row.type as 'publishable' | 'secret',
    keyPrefix: row.keyPrefix,
    label: row.label,
    allowedOrigins: row.allowedOrigins ?? [],
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastUsedAt,
    createdAt: row.createdAt,
  };
}

function derivePresetFromInterval(
  createdAt: Date,
  expiresAt: Date | null,
): ExpiryPreset {
  if (!expiresAt) return 'never';
  const days = Math.round(
    (expiresAt.getTime() - createdAt.getTime()) / (24 * 60 * 60 * 1000),
  );
  if (days <= 45) return '30d';
  if (days <= 180) return '90d';
  return '1y';
}
