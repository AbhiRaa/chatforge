import { beforeEach, describe, expect, it, vi } from 'vitest';
import { register } from 'prom-client';

const mockCreateMany = vi.fn();

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    LLM_PROVIDER: 'openai' as const,
    OPENAI_API_KEY: 'test-key',
    ANTHROPIC_API_KEY: undefined,
    EMBEDDING_PROVIDER: 'openai' as const,
    EMBEDDING_MODEL: 'text-embedding-3-small',
    CONVERSATION_INACTIVITY_MS: 30 * 60 * 1000,
  }),
}));

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    leadSignal: {
      createMany: mockCreateMany,
    },
  }),
}));

import type { LeadIntel } from '../../chat/lead-intel.extractor.js';
import {
  emitCatalogSignals,
  emitIdentitySignals,
  emitLlmSignals,
  emitMetaSignals,
  emitRegexSignals,
} from '../signal-emitter.js';
import { leadSignalEmittedTotal } from '../../../middleware/metrics.js';

const CTX = { tenantId: 'tenant-1', conversationId: 'conv-1', turnIndex: 3 };

function lastCallData(): Array<{
  source: string;
  signalType: string;
  value: Record<string, unknown>;
  confidence: number;
  dedupKey: string;
  tenantId: string;
  conversationId: string;
  turnIndex: number;
}> {
  const call = mockCreateMany.mock.calls.at(-1);
  if (!call) throw new Error('no createMany call');
  const arg = call[0] as { data: unknown };
  return arg.data as Array<{
    source: string;
    signalType: string;
    value: Record<string, unknown>;
    confidence: number;
    dedupKey: string;
    tenantId: string;
    conversationId: string;
    turnIndex: number;
  }>;
}

beforeEach(() => {
  vi.clearAllMocks();
  register.resetMetrics();
  mockCreateMany.mockImplementation(async ({ data }: { data: unknown[] }) => ({
    count: data.length,
  }));
});

describe('emitLlmSignals', () => {
  it('returns 0 and makes no DB call when intel is null', async () => {
    const count = await emitLlmSignals(CTX, null);
    expect(count).toBe(0);
    expect(mockCreateMany).not.toHaveBeenCalled();
  });

  it('emits one signal per populated field with high confidence = 0.9', async () => {
    const intel: LeadIntel = {
      name: 'John Doe',
      organization: 'Aim Hospital',
      email: 'John@Example.com',
      phone: '9876543210',
      productInterests: ['pulse oximeter', 'bp monitor'],
      intent: {
        bulkInquiry: true,
        exitIntent: false,
        humanHandoff: true,
        outOfStockAsk: true,
      },
      confidence: 'high',
    };

    const count = await emitLlmSignals(CTX, intel);

    // email, phone, name, org, 2 products, 3 intents = 9
    expect(count).toBe(9);

    const data = lastCallData();
    expect(data).toHaveLength(9);
    // Every row carries the ctx triple
    for (const row of data) {
      expect(row.tenantId).toBe('tenant-1');
      expect(row.conversationId).toBe('conv-1');
      expect(row.turnIndex).toBe(3);
      expect(row.source).toBe('llm');
      expect(row.confidence).toBe(0.9);
      expect(row.dedupKey).toMatch(/^[a-z_]+:llm:[0-9a-f]{16}$/);
    }

    const byType = Object.fromEntries(data.map((d) => [d.signalType, d.value]));
    expect(byType['email']).toEqual({ email: 'john@example.com' }); // normalized
    expect(byType['phone']).toEqual({ phone: '+919876543210' }); // E.164
    expect(byType['name']).toEqual({ name: 'John Doe' });
    expect(byType['org']).toEqual({ org: 'Aim Hospital' });

    const productRows = data.filter((d) => d.signalType === 'product');
    expect(productRows).toHaveLength(2);
    expect(productRows.map((r) => r.value['name']).sort()).toEqual(['bp monitor', 'pulse oximeter']);

    const intentTypes = data
      .filter((d) => d.signalType.startsWith('intent_'))
      .map((d) => d.signalType)
      .sort();
    expect(intentTypes).toEqual(['intent_bulk', 'intent_handoff', 'intent_oos']);
  });

  it('maps medium/low confidence correctly', async () => {
    const intel: LeadIntel = {
      name: null,
      organization: null,
      email: 'a@b.com',
      phone: null,
      productInterests: [],
      intent: {
        bulkInquiry: false,
        exitIntent: false,
        humanHandoff: false,
        outOfStockAsk: false,
      },
      confidence: 'medium',
    };
    await emitLlmSignals(CTX, intel);
    expect(lastCallData()[0]?.confidence).toBe(0.7);

    mockCreateMany.mockClear();
    await emitLlmSignals(CTX, { ...intel, confidence: 'low' });
    expect(lastCallData()[0]?.confidence).toBe(0.4);
  });

  it('drops LLM-hallucinated bad email/phone via validators', async () => {
    const intel: LeadIntel = {
      name: null,
      organization: null,
      email: 'not-an-email',
      phone: '12345', // too short
      productInterests: [],
      intent: {
        bulkInquiry: false,
        exitIntent: false,
        humanHandoff: false,
        outOfStockAsk: false,
      },
      confidence: 'high',
    };
    const count = await emitLlmSignals(CTX, intel);
    expect(count).toBe(0);
    expect(mockCreateMany).not.toHaveBeenCalled();
  });
});

describe('emitRegexSignals', () => {
  it('returns 0 with no DB call when scan is all null/empty', async () => {
    const count = await emitRegexSignals(CTX, {
      email: null,
      phone: null,
      name: null,
      organization: null,
      productInterests: [],
    });
    expect(count).toBe(0);
    expect(mockCreateMany).not.toHaveBeenCalled();
  });

  it('emits phone + product with confidence 0.8', async () => {
    const count = await emitRegexSignals(CTX, {
      email: null,
      phone: '+919876543210',
      name: null,
      organization: null,
      productInterests: ['stethoscope'],
    });
    expect(count).toBe(2);
    const data = lastCallData();
    expect(data).toHaveLength(2);
    for (const row of data) {
      expect(row.source).toBe('regex');
      expect(row.confidence).toBe(0.8);
    }
    const types = data.map((d) => d.signalType).sort();
    expect(types).toEqual(['phone', 'product']);
  });
});

describe('emitCatalogSignals', () => {
  it('emits intent_oos at confidence 1.0 when catalog confirms OOS', async () => {
    const count = await emitCatalogSignals(CTX, {
      oosIntent: true,
      productResults: [
        { id: 'p-1', name: 'Oximeter A', stockStatus: 'instock' },
        { id: 'p-2', name: 'Oximeter B', stockStatus: 'out_of_stock' },
        { id: 'p-3', name: 'Oximeter C', stockStatus: 'on_backorder' },
      ],
    });

    expect(count).toBe(1);
    const data = lastCallData();
    expect(data).toHaveLength(1);
    expect(data[0]?.source).toBe('catalog');
    expect(data[0]?.signalType).toBe('intent_oos');
    expect(data[0]?.confidence).toBe(1.0);
    expect(data[0]?.value).toEqual({
      productIds: ['p-2', 'p-3'],
      productNames: ['Oximeter B', 'Oximeter C'],
    });
  });

  it('emits 0 when intent but no product is OOS', async () => {
    const count = await emitCatalogSignals(CTX, {
      oosIntent: true,
      productResults: [{ id: 'p-1', name: 'In Stock', stockStatus: 'instock' }],
    });
    expect(count).toBe(0);
    expect(mockCreateMany).not.toHaveBeenCalled();
  });

  it('emits 0 when oosIntent is false even if products are OOS', async () => {
    const count = await emitCatalogSignals(CTX, {
      oosIntent: false,
      productResults: [{ id: 'p-1', name: 'OOS', stockStatus: 'out_of_stock' }],
    });
    expect(count).toBe(0);
  });
});

describe('emitIdentitySignals', () => {
  it('returns 0 when customerData is undefined', async () => {
    const count = await emitIdentitySignals(CTX, undefined);
    expect(count).toBe(0);
    expect(mockCreateMany).not.toHaveBeenCalled();
  });

  it('emits email, phone, name at confidence 1.0', async () => {
    const count = await emitIdentitySignals(CTX, {
      wcCustomerId: 42,
      email: 'jane@example.com',
      firstName: 'Jane',
      lastName: 'Doe',
      phone: '9876543210',
    });
    expect(count).toBe(3);
    const data = lastCallData();
    for (const row of data) {
      expect(row.source).toBe('identity');
      expect(row.confidence).toBe(1.0);
    }
    const byType = Object.fromEntries(data.map((d) => [d.signalType, d.value]));
    expect(byType['email']).toEqual({ email: 'jane@example.com' });
    expect(byType['phone']).toEqual({ phone: '+919876543210' });
    expect(byType['name']).toEqual({ name: 'Jane Doe' });
  });

  it('skips phone when WC phone fails validation', async () => {
    const count = await emitIdentitySignals(CTX, {
      email: 'jane@example.com',
      firstName: 'Jane',
      phone: 'not-a-number',
    });
    expect(count).toBe(2);
    const types = lastCallData()
      .map((d) => d.signalType)
      .sort();
    expect(types).toEqual(['email', 'name']);
  });
});

describe('emitMetaSignals', () => {
  it('emits 0 when all flags are false', async () => {
    const count = await emitMetaSignals(CTX, {
      bulkInquiry: false,
      exitIntent: false,
      handoffRequested: false,
      oosAsk: false,
    });
    expect(count).toBe(0);
    expect(mockCreateMany).not.toHaveBeenCalled();
  });

  it('emits one intent_* per true flag at confidence 0.8', async () => {
    const count = await emitMetaSignals(CTX, {
      bulkInquiry: true,
      exitIntent: true,
      handoffRequested: false,
      oosAsk: true,
    });
    expect(count).toBe(3);
    const data = lastCallData();
    for (const row of data) {
      expect(row.source).toBe('meta');
      expect(row.confidence).toBe(0.8);
      expect(row.value).toEqual({ detected: true });
    }
    const types = data.map((d) => d.signalType).sort();
    expect(types).toEqual(['intent_bulk', 'intent_exit', 'intent_oos']);
  });
});

describe('dedup', () => {
  it('produces identical dedupKeys for identical emissions (DB collapses on constraint)', async () => {
    const scan = {
      email: 'a@b.com',
      phone: null,
      name: null,
      organization: null,
      productInterests: [] as string[],
    };

    await emitRegexSignals(CTX, scan);
    const firstKey = lastCallData()[0]?.dedupKey;

    // Second call: DB returns 0 inserted because skipDuplicates honored the constraint
    mockCreateMany.mockImplementationOnce(async () => ({ count: 0 }));
    const secondCount = await emitRegexSignals(CTX, scan);

    expect(secondCount).toBe(0);
    expect(lastCallData()[0]?.dedupKey).toBe(firstKey);
  });
});

describe('metrics', () => {
  it('increments leadSignalEmittedTotal once per surviving signal, labelled by source/type', async () => {
    await emitRegexSignals(CTX, {
      email: 'a@b.com',
      phone: '+919876543210',
      name: null,
      organization: null,
      productInterests: ['stethoscope'],
    });

    const metric = await leadSignalEmittedTotal.get();
    const regexEmail = metric.values.find(
      (v) =>
        v.labels['tenant_id'] === 'tenant-1' &&
        v.labels['source'] === 'regex' &&
        v.labels['signal_type'] === 'email',
    );
    const regexPhone = metric.values.find(
      (v) =>
        v.labels['source'] === 'regex' && v.labels['signal_type'] === 'phone',
    );
    const regexProduct = metric.values.find(
      (v) =>
        v.labels['source'] === 'regex' && v.labels['signal_type'] === 'product',
    );
    expect(regexEmail?.value).toBe(1);
    expect(regexPhone?.value).toBe(1);
    expect(regexProduct?.value).toBe(1);
  });
});
