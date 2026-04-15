import { beforeEach, describe, expect, it, vi } from 'vitest';
import { register } from 'prom-client';

const { mockCreate } = vi.hoisted(() => ({
  mockCreate: vi.fn(),
}));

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
    leadSignalMismatch: {
      create: mockCreate,
    },
  }),
}));

vi.mock('@chatforge/core', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@chatforge/core');
  return { ...actual, generateId: () => 'mm-test-id' };
});

import type { LeadIntel } from '../../chat/lead-intel.extractor.js';
import { recordMismatches } from '../shadow-extractor.js';
import { leadSignalMismatchTotal } from '../../../middleware/metrics.js';

const CTX = { tenantId: 'tenant-1', conversationId: 'conv-1', turnIndex: 4 };

function makeIntel(partial: Partial<LeadIntel>): LeadIntel {
  return {
    name: null,
    organization: null,
    email: null,
    phone: null,
    productInterests: [],
    intent: {
      bulkInquiry: false,
      exitIntent: false,
      humanHandoff: false,
      outOfStockAsk: false,
    },
    confidence: 'high',
    ...partial,
  };
}

beforeEach(() => {
  mockCreate.mockReset();
  mockCreate.mockResolvedValue({});
  register.resetMetrics();
});

describe('recordMismatches', () => {
  it('LLM wins on email when confidence is high', async () => {
    await recordMismatches({
      ...CTX,
      llmIntel: makeIntel({ email: 'alice@example.com', confidence: 'high' }),
      regexIntel: { email: 'bob@example.com' },
    });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const data = mockCreate.mock.calls[0]![0].data;
    expect(data.field).toBe('email');
    expect(data.llmValue).toBe('alice@example.com');
    expect(data.regexValue).toBe('bob@example.com');
    expect(data.resolvedTo).toBe('llm');
    expect(data.tenantId).toBe('tenant-1');
  });

  it('LLM wins when confidence is medium', async () => {
    await recordMismatches({
      ...CTX,
      llmIntel: makeIntel({ phone: '9876543210', confidence: 'medium' }),
      regexIntel: { phone: '1234567890' },
    });

    const data = mockCreate.mock.calls[0]![0].data;
    expect(data.resolvedTo).toBe('llm');
  });

  it('regex wins when LLM confidence is low', async () => {
    await recordMismatches({
      ...CTX,
      llmIntel: makeIntel({ email: 'guess@example.com', confidence: 'low' }),
      regexIntel: { email: 'real@example.com' },
    });

    const data = mockCreate.mock.calls[0]![0].data;
    expect(data.resolvedTo).toBe('regex');
  });

  it('skips fields where both values are null/empty', async () => {
    await recordMismatches({
      ...CTX,
      llmIntel: makeIntel({}),
      regexIntel: {},
    });

    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('skips fields where values match case-insensitively', async () => {
    await recordMismatches({
      ...CTX,
      llmIntel: makeIntel({ email: 'Alice@Example.com', confidence: 'high' }),
      regexIntel: { email: 'alice@example.com' },
    });

    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('regex wins on name when LLM value fails validateName', async () => {
    // "x" fails validateName (needs 2+ letters)
    await recordMismatches({
      ...CTX,
      llmIntel: makeIntel({ name: 'x', confidence: 'high' }),
      regexIntel: { name: 'Rajesh Kumar' },
    });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const data = mockCreate.mock.calls[0]![0].data;
    expect(data.field).toBe('name');
    expect(data.resolvedTo).toBe('regex');
  });

  it('LLM wins on name when LLM value passes validateName and confidence high', async () => {
    await recordMismatches({
      ...CTX,
      llmIntel: makeIntel({ name: 'Rajesh Kumar', confidence: 'high' }),
      regexIntel: { name: 'Bob' },
    });

    const data = mockCreate.mock.calls[0]![0].data;
    expect(data.resolvedTo).toBe('llm');
  });

  it('records multiple fields independently in one call', async () => {
    await recordMismatches({
      ...CTX,
      llmIntel: makeIntel({
        email: 'x@x.com',
        phone: '9876543210',
        confidence: 'high',
      }),
      regexIntel: { email: 'y@y.com', phone: '1234567890' },
    });

    expect(mockCreate).toHaveBeenCalledTimes(2);
    const fields = mockCreate.mock.calls.map((c) => c[0].data.field);
    expect(fields).toEqual(['email', 'phone']);
  });

  it('records when only one side has a value (still a disagreement)', async () => {
    await recordMismatches({
      ...CTX,
      llmIntel: makeIntel({ email: 'alice@example.com', confidence: 'high' }),
      regexIntel: {},
    });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const data = mockCreate.mock.calls[0]![0].data;
    expect(data.llmValue).toBe('alice@example.com');
    expect(data.regexValue).toBeUndefined();
    expect(data.resolvedTo).toBe('llm');
  });

  it('swallows DB errors and does not throw', async () => {
    mockCreate.mockRejectedValueOnce(new Error('db down'));

    await expect(
      recordMismatches({
        ...CTX,
        llmIntel: makeIntel({ email: 'a@b.com', confidence: 'high' }),
        regexIntel: { email: 'c@d.com' },
      }),
    ).resolves.toBeUndefined();
  });

  it('increments leadSignalMismatchTotal per field on each recorded mismatch', async () => {
    await recordMismatches({
      ...CTX,
      llmIntel: makeIntel({
        email: 'a@b.com',
        phone: '9876543210',
        confidence: 'high',
      }),
      regexIntel: { email: 'c@d.com', phone: '1111111111' },
    });

    const metric = await leadSignalMismatchTotal.get();
    const email = metric.values.find(
      (v) => v.labels['tenant_id'] === 'tenant-1' && v.labels['field'] === 'email',
    );
    const phone = metric.values.find(
      (v) => v.labels['tenant_id'] === 'tenant-1' && v.labels['field'] === 'phone',
    );
    expect(email?.value).toBe(1);
    expect(phone?.value).toBe(1);
  });

  it('handles null llmIntel (LLM extractor failed)', async () => {
    await recordMismatches({
      ...CTX,
      llmIntel: null,
      regexIntel: { email: 'real@example.com' },
    });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const data = mockCreate.mock.calls[0]![0].data;
    expect(data.llmValue).toBeUndefined();
    expect(data.regexValue).toBe('real@example.com');
    // No LLM confidence → regex wins
    expect(data.resolvedTo).toBe('regex');
  });
});
