import { describe, it, expect, vi, beforeEach } from 'vitest';
import { register } from 'prom-client';

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    LLM_PROVIDER: 'openai' as const,
    OPENAI_API_KEY: 'test-key',
    CONVERSATION_INACTIVITY_MS: 30 * 60 * 1000,
  }),
}));

const { errorMock, warnMock } = vi.hoisted(() => ({
  errorMock: vi.fn(),
  warnMock: vi.fn(),
}));
vi.mock('pino', () => {
  const factory = () => ({
    warn: warnMock,
    info: vi.fn(),
    error: errorMock,
    debug: vi.fn(),
  });
  return { default: factory, pino: factory };
});

const mockLeadSignalFindMany = vi.fn();
const mockLeadFindFirst = vi.fn();
const mockLeadCreate = vi.fn();
const mockLeadUpdate = vi.fn();
const mockLeadAuditLogCreate = vi.fn();
const mockTenantFindUnique = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    leadSignal: { findMany: mockLeadSignalFindMany },
    lead: {
      findFirst: mockLeadFindFirst,
      create: mockLeadCreate,
      update: mockLeadUpdate,
    },
    leadAuditLog: { create: mockLeadAuditLogCreate },
    tenant: { findUnique: mockTenantFindUnique },
  }),
}));

let idCounter = 0;
vi.mock('@chatforge/core', () => ({
  generateId: () => `test-uuid-${++idCounter}`,
}));

const mockEnqueueWebhook = vi.fn().mockResolvedValue('job-1');
vi.mock('../webhook.worker.js', () => ({
  enqueueWebhook: (...args: unknown[]) => mockEnqueueWebhook(...args),
}));

import { LeadReducer } from '../lead-reducer.js';
import {
  leadCapturedTotal,
  leadReducerRebuildDuration,
} from '../../../middleware/metrics.js';

type Signal = {
  id: string;
  source: string;
  signalType: string;
  turnIndex: number;
  confidence: number;
  value: Record<string, unknown>;
  createdAt: Date;
};

function sig(s: Partial<Signal>): Signal {
  return {
    id: s.id ?? `sig-${Math.random()}`,
    source: s.source ?? 'llm',
    signalType: s.signalType ?? 'email',
    turnIndex: s.turnIndex ?? 0,
    confidence: s.confidence ?? 0.9,
    value: s.value ?? {},
    createdAt: s.createdAt ?? new Date('2025-01-01T00:00:00Z'),
  };
}

describe('LeadReducer', () => {
  let reducer: LeadReducer;

  beforeEach(() => {
    vi.clearAllMocks();
    register.resetMetrics();
    idCounter = 0;
    reducer = new LeadReducer();
    mockLeadFindFirst.mockResolvedValue(null);
    mockLeadAuditLogCreate.mockResolvedValue({});
    mockTenantFindUnique.mockResolvedValue(null);
    mockTenantFindUnique.mockResolvedValue({ config: null });
    mockLeadCreate.mockImplementation((args: { data: Record<string, unknown> }) =>
      Promise.resolve({
        id: args.data['id'],
        tenantId: args.data['tenantId'],
        conversationId: args.data['conversationId'],
        visitorId: args.data['visitorId'] ?? null,
        email: args.data['email'] ?? null,
        phone: args.data['phone'] ?? null,
        name: args.data['name'] ?? null,
        organization: args.data['organization'] ?? null,
        interestedProduct: args.data['interestedProduct'] ?? null,
        type: args.data['type'],
        priority: args.data['priority'],
        tags: args.data['tags'] ?? [],
        productInterests: args.data['productInterests'] ?? [],
        source: args.data['source'] ?? 'chat',
        webhookStatus: 'none',
        webhookRetryCount: 0,
        score: args.data['score'] ?? 0,
        scoreBreakdown: args.data['scoreBreakdown'] ?? null,
      }),
    );
  });

  it('returns null when no signals exist', async () => {
    mockLeadSignalFindMany.mockResolvedValue([]);

    const result = await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1');

    expect(result).toBeNull();
    expect(mockLeadCreate).not.toHaveBeenCalled();
    expect(mockLeadUpdate).not.toHaveBeenCalled();
  });

  it('LLM high-confidence org wins over regex-null', async () => {
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'llm',
        signalType: 'org',
        value: { org: 'Acme Hospital' },
        confidence: 0.9,
      }),
      // regex didn't fire for org — only the LLM signal is present
    ]);

    const result = await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1');

    expect(result).not.toBeNull();
    expect(mockLeadCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ organization: 'Acme Hospital' }),
      }),
    );
  });

  it('LLM low-confidence email loses to regex valid email (0.8 > 0.4)', async () => {
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'llm',
        signalType: 'email',
        value: { email: 'llm-guess@test.com' },
        confidence: 0.4,
      }),
      sig({
        source: 'regex',
        signalType: 'email',
        value: { email: 'regex-found@test.com' },
        confidence: 0.8,
      }),
    ]);

    await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1');

    expect(mockLeadCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ email: 'regex-found@test.com' }),
      }),
    );
  });

  it('rebuildAll is idempotent — running twice produces identical fields', async () => {
    // First run: creates. Second run: "existing" returned, updates with same data.
    const signals = [
      sig({
        source: 'llm',
        signalType: 'phone',
        value: { phone: '+919013788696' },
        confidence: 0.9,
      }),
      sig({
        source: 'regex',
        signalType: 'product',
        value: { name: 'Stethoscope' },
        confidence: 0.8,
      }),
    ];
    mockLeadSignalFindMany.mockResolvedValue(signals);

    const first = await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1');
    expect(first).not.toBeNull();

    // Second run — same signals, lead already exists.
    mockLeadFindFirst.mockResolvedValueOnce({
      id: first!.id,
      tenantId: 'tenant-1',
      email: null,
      phone: '+919013788696',
      name: null,
      organization: null,
      productInterests: ['stethoscope'],
      tags: [],
      visitorId: 'visitor-1',
      interestedProduct: 'stethoscope',
      webhookStatus: 'none',
      webhookRetryCount: 0,
    });
    mockLeadUpdate.mockImplementation((args: { where: { id: string }; data: Record<string, unknown> }) =>
      Promise.resolve({
        id: args.where.id,
        tenantId: 'tenant-1',
        conversationId: 'conv-1',
        visitorId: 'visitor-1',
        email: args.data['email'] ?? null,
        phone: args.data['phone'] ?? null,
        name: args.data['name'] ?? null,
        organization: args.data['organization'] ?? null,
        interestedProduct: args.data['interestedProduct'] ?? null,
        type: args.data['type'],
        priority: args.data['priority'],
        tags: args.data['tags'] ?? [],
        productInterests: args.data['productInterests'] ?? [],
        source: 'chat',
        webhookStatus: 'none',
        webhookRetryCount: 0,
        score: args.data['score'] ?? 0,
        scoreBreakdown: args.data['scoreBreakdown'],
      }),
    );

    const second = await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1');

    const keyFields = (
      lead: { phone: string | null; productInterests: string[]; score: number; tags: string[] } | null,
    ) =>
      JSON.stringify({
        phone: lead?.phone,
        productInterests: lead?.productInterests,
        score: lead?.score,
        tags: lead?.tags,
      });

    expect(keyFields(first)).toEqual(keyFields(second));
  });

  it('OOS tag requires BOTH non-catalog and catalog intent_oos signals', async () => {
    // Only catalog signal — no user-ask → should NOT tag.
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'catalog',
        signalType: 'intent_oos',
        value: { productIds: ['p1'] },
        confidence: 1.0,
      }),
      sig({
        source: 'regex',
        signalType: 'phone',
        value: { phone: '+919013788696' },
        confidence: 0.8,
      }),
    ]);

    await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1');

    expect(mockLeadCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tags: expect.not.arrayContaining(['out_of_stock']) }),
      }),
    );
  });

  it('OOS tag IS set when both llm/meta intent_oos AND catalog intent_oos present', async () => {
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'llm',
        signalType: 'intent_oos',
        value: { detected: true },
        confidence: 0.9,
      }),
      sig({
        source: 'catalog',
        signalType: 'intent_oos',
        value: { productIds: ['p1'] },
        confidence: 1.0,
      }),
      sig({
        source: 'regex',
        signalType: 'phone',
        value: { phone: '+919013788696' },
        confidence: 0.8,
      }),
    ]);

    await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1');

    expect(mockLeadCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tags: expect.arrayContaining(['out_of_stock']) }),
      }),
    );
  });

  it('reducer swallows errors and returns null on DB failure', async () => {
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'regex',
        signalType: 'email',
        value: { email: 'a@b.com' },
        confidence: 0.8,
      }),
    ]);
    mockLeadCreate.mockRejectedValueOnce(new Error('DB upsert failed'));

    const result = await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1');

    expect(result).toBeNull();
    expect(errorMock).toHaveBeenCalled();
  });

  it('"5870 case" — phone + product + llm/catalog OOS yields contact lead, score 40, out_of_stock tag', async () => {
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'llm',
        signalType: 'phone',
        value: { phone: '+919013788696' },
        confidence: 0.9,
      }),
      sig({
        source: 'llm',
        signalType: 'product',
        value: { name: 'Stethoscope' },
        confidence: 0.9,
      }),
      sig({
        source: 'llm',
        signalType: 'intent_oos',
        value: { detected: true },
        confidence: 0.9,
      }),
      sig({
        source: 'catalog',
        signalType: 'intent_oos',
        value: { productIds: ['p1'], productNames: ['Stethoscope'] },
        confidence: 1.0,
      }),
    ]);

    const result = await reducer.rebuild('tenant-1', 'conv-5870', 'visitor-5870');

    expect(result).not.toBeNull();
    expect(mockLeadCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          phone: '+919013788696',
          productInterests: ['stethoscope'],
          tags: expect.arrayContaining(['out_of_stock']),
          type: 'contact',
          score: 40,
        }),
      }),
    );
  });

  it('writes a lead_audit_log entry with reducer_run action', async () => {
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'regex',
        signalType: 'email',
        value: { email: 'a@b.com' },
        confidence: 0.8,
      }),
    ]);

    await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1');

    expect(mockLeadAuditLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'reducer_run',
          conversationId: 'conv-1',
          tenantId: 'tenant-1',
          payload: expect.objectContaining({
            signalCount: 1,
            score: expect.any(Number),
          }),
        }),
      }),
    );
  });

  it('enqueues webhook only on create transition when webhookUrl provided', async () => {
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'regex',
        signalType: 'email',
        value: { email: 'a@b.com' },
        confidence: 0.8,
      }),
    ]);

    await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1', 'https://hooks.example.com/leads');

    expect(mockEnqueueWebhook).toHaveBeenCalledWith(
      expect.objectContaining({
        webhookUrl: 'https://hooks.example.com/leads',
        lead: expect.objectContaining({ email: 'a@b.com' }),
      }),
    );
  });

  it('does NOT enqueue webhook on update path (lead already exists)', async () => {
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'regex',
        signalType: 'email',
        value: { email: 'a@b.com' },
        confidence: 0.8,
      }),
    ]);
    mockLeadFindFirst.mockResolvedValue({
      id: 'existing',
      tenantId: 'tenant-1',
      email: 'a@b.com',
      phone: null,
      name: null,
      organization: null,
      productInterests: [],
      tags: [],
      visitorId: 'visitor-1',
      interestedProduct: null,
      webhookStatus: 'none',
      webhookRetryCount: 0,
    });
    mockLeadUpdate.mockResolvedValue({
      id: 'existing',
      tenantId: 'tenant-1',
      email: 'a@b.com',
      phone: null,
      name: null,
      organization: null,
      productInterests: [],
      tags: [],
      visitorId: 'visitor-1',
      interestedProduct: null,
      type: 'warm',
      priority: 'low',
      score: 15,
      source: 'chat',
      webhookStatus: 'none',
      webhookRetryCount: 0,
      scoreBreakdown: null,
    });

    await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1', 'https://hooks.example.com/leads');

    expect(mockEnqueueWebhook).not.toHaveBeenCalled();
  });

  it('name reconciliation: LLM medium (0.7) outranks regex (0.8)', async () => {
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'llm',
        signalType: 'name',
        value: { name: 'Dr Jane Smith' },
        confidence: 0.7,
      }),
      sig({
        source: 'regex',
        signalType: 'name',
        value: { name: 'Smith' },
        confidence: 0.8,
      }),
    ]);

    await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1');

    expect(mockLeadCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: 'Dr Jane Smith' }),
      }),
    );
  });

  it('wcCustomer true when an identity-source email signal is present', async () => {
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'identity',
        signalType: 'email',
        value: { email: 'customer@test.com' },
        confidence: 1.0,
      }),
    ]);

    await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1');

    expect(mockLeadCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ type: 'customer' }),
      }),
    );
  });

  it('metrics: increments leadCapturedTotal and observes rebuild duration on success', async () => {
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'regex',
        signalType: 'email',
        value: { email: 'a@b.com' },
        confidence: 0.8,
      }),
    ]);

    await reducer.rebuild('tenant-metric', 'conv-1', 'visitor-1');

    const captured = await leadCapturedTotal.get();
    const hit = captured.values.find((v) => v.labels['tenant_id'] === 'tenant-metric');
    expect(hit?.value).toBe(1);

    const durHist = await leadReducerRebuildDuration.get();
    const count = durHist.values.find(
      (v) =>
        v.labels['tenant_id'] === 'tenant-metric' &&
        v.metricName === 'lead_reducer_rebuild_duration_seconds_count',
    );
    expect(count?.value).toBe(1);
  });

  it('metrics: does NOT observe duration when signals is empty (early-exit path)', async () => {
    mockLeadSignalFindMany.mockResolvedValue([]);

    await reducer.rebuild('tenant-empty', 'conv-e', 'visitor-e');

    const durHist = await leadReducerRebuildDuration.get();
    const count = durHist.values.find(
      (v) =>
        v.labels['tenant_id'] === 'tenant-empty' &&
        v.metricName === 'lead_reducer_rebuild_duration_seconds_count',
    );
    // undefined or 0 — no observation landed
    expect(count?.value ?? 0).toBe(0);
  });

  it('sets lastActivityAt on lead create', async () => {
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'regex',
        signalType: 'email',
        value: { email: 'a@b.com' },
        confidence: 0.8,
      }),
    ]);

    await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1');

    expect(mockLeadCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ lastActivityAt: expect.any(Date) }),
      }),
    );
  });

  it('sets lastActivityAt on lead update', async () => {
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'regex',
        signalType: 'email',
        value: { email: 'a@b.com' },
        confidence: 0.8,
      }),
    ]);
    mockLeadFindFirst.mockResolvedValue({
      id: 'existing-lead',
      tenantId: 'tenant-1',
      email: 'a@b.com',
      phone: null,
      name: null,
      organization: null,
      productInterests: [],
      tags: [],
      visitorId: 'visitor-1',
      interestedProduct: null,
      webhookStatus: 'none',
      webhookRetryCount: 0,
      lastActivityAt: new Date('2025-01-01T00:00:00Z'),
    });
    mockLeadUpdate.mockResolvedValue({
      id: 'existing-lead',
      tenantId: 'tenant-1',
      email: 'a@b.com',
      type: 'warm',
      priority: 'low',
      score: 15,
      tags: [],
      productInterests: [],
    });

    await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1');

    expect(mockLeadUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ lastActivityAt: expect.any(Date) }),
      }),
    );
  });

  it('applies tenant-scoped scoringWeights from tenant.config', async () => {
    // Default email weight is 15; override to 30 → score for email-only lead doubles.
    mockTenantFindUnique.mockResolvedValue({
      config: { scoringWeights: { email: 30 } },
    });
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'regex',
        signalType: 'email',
        value: { email: 'a@b.com' },
        confidence: 0.8,
      }),
    ]);

    await reducer.rebuild('tenant-weighted', 'conv-1', 'visitor-1');

    expect(mockLeadCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ score: 30 }),
      }),
    );
  });

  it('passes staleAgeDays from existing lead lastActivityAt into the scorer', async () => {
    // Existing lead with lastActivityAt 45 days ago triggers the 0.5× multiplier.
    // Fresh signals produce email (15pts) → 15 × 0.5 = 8 (rounded).
    const fortyFiveDaysAgo = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
    mockLeadSignalFindMany.mockResolvedValue([
      sig({
        source: 'regex',
        signalType: 'email',
        value: { email: 'a@b.com' },
        confidence: 0.8,
      }),
    ]);
    mockLeadFindFirst.mockResolvedValue({
      id: 'existing-decay',
      tenantId: 'tenant-1',
      email: null,
      phone: null,
      name: null,
      organization: null,
      productInterests: [],
      tags: [],
      visitorId: 'visitor-1',
      interestedProduct: null,
      webhookStatus: 'none',
      webhookRetryCount: 0,
      lastActivityAt: fortyFiveDaysAgo,
    });
    mockLeadUpdate.mockResolvedValue({
      id: 'existing-decay',
      tenantId: 'tenant-1',
      email: 'a@b.com',
      type: 'warm',
      priority: 'low',
      score: 8,
      tags: [],
      productInterests: [],
    });

    await reducer.rebuild('tenant-1', 'conv-1', 'visitor-1');

    expect(mockLeadUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ score: Math.round(15 * 0.5) }),
      }),
    );
  });
});
