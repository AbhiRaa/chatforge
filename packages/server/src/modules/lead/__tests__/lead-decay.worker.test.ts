import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('pino', () => {
  const factory = () => ({
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  });
  return { default: factory, pino: factory };
});

const mockLeadFindMany = vi.fn();
const mockLeadUpdate = vi.fn();
const mockTenantFindUnique = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    lead: {
      findMany: mockLeadFindMany,
      update: mockLeadUpdate,
    },
    tenant: { findUnique: mockTenantFindUnique },
  }),
}));

// The worker imports `getQueue`/`createWorker` at module load; those try to
// construct BullMQ Queue instances. Stub them out so importing the worker is
// side-effect-free in tests.
vi.mock('../../../lib/queue/index.js', () => ({
  QUEUE_NAMES: { LEAD_DECAY: 'lead-decay' },
  getQueue: vi.fn(() => ({ upsertJobScheduler: vi.fn(), add: vi.fn() })),
  createWorker: vi.fn(() => ({ on: vi.fn() })),
  defaultJobOptions: () => ({}),
}));

import { processDecay } from '../lead-decay.worker.js';

function fakeJob(cutoff?: string) {
  return {
    id: 'test-job',
    data: cutoff ? { cutoff } : {},
  } as Parameters<typeof processDecay>[0];
}

const DAY = 24 * 60 * 60 * 1000;

describe('processDecay', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTenantFindUnique.mockResolvedValue({ config: null });
  });

  it('decays a stale lead — score halves, tags/identity preserved, lastActivityAt NOT touched', async () => {
    const fortyDaysAgo = new Date(Date.now() - 40 * DAY);
    mockLeadFindMany.mockResolvedValue([
      {
        id: 'lead-1',
        tenantId: 'tenant-1',
        score: 60,
        email: 'a@b.com',
        phone: '+919876543210',
        name: null,
        organization: null,
        productInterests: ['stethoscope'],
        tags: ['bulk_inquiry'],
        type: 'contact',
        lastActivityAt: fortyDaysAgo,
        scoreBreakdown: {},
      },
    ]);

    await processDecay(fakeJob());

    expect(mockLeadUpdate).toHaveBeenCalledTimes(1);
    const call = mockLeadUpdate.mock.calls[0]![0] as {
      where: { id: string };
      data: Record<string, unknown>;
    };
    expect(call.where.id).toBe('lead-1');

    // email(15) + phone(20) + productInterest(5) + bulk(15) = 55 → × 0.5 = 28 (rounded).
    expect(call.data['score']).toBe(28);
    // Recomputed type should still be b2b (bulkInquiry in tags).
    expect(call.data['type']).toBe('b2b');
    // lastActivityAt must NOT be present — decay should not reset the clock.
    expect(call.data).not.toHaveProperty('lastActivityAt');
    // scoreBreakdown IS updated to reflect the new score.
    expect(call.data['scoreBreakdown']).toBeDefined();
  });

  it('does not touch fresh leads (findMany returns empty → no updates)', async () => {
    mockLeadFindMany.mockResolvedValue([]);

    await processDecay(fakeJob());

    expect(mockLeadUpdate).not.toHaveBeenCalled();
  });

  it('skips lead when recomputed score matches existing (no spurious updates)', async () => {
    // A lead whose score was already persisted AT the decayed value.
    // email(15) → with stale×0.5 = 8, but if stored score already 8, skip.
    const fortyDaysAgo = new Date(Date.now() - 40 * DAY);
    mockLeadFindMany.mockResolvedValue([
      {
        id: 'lead-stable',
        tenantId: 'tenant-1',
        score: 8,
        email: 'a@b.com',
        phone: null,
        name: null,
        organization: null,
        productInterests: [],
        tags: [],
        type: 'warm',
        lastActivityAt: fortyDaysAgo,
        scoreBreakdown: {},
      },
    ]);

    await processDecay(fakeJob());

    expect(mockLeadUpdate).not.toHaveBeenCalled();
  });

  it('queries leads older than 30 days by default', async () => {
    mockLeadFindMany.mockResolvedValue([]);

    await processDecay(fakeJob());

    expect(mockLeadFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          lastActivityAt: expect.objectContaining({ lt: expect.any(Date) }),
          score: { gt: 0 },
        }),
      }),
    );

    const args = mockLeadFindMany.mock.calls[0]![0] as { where: { lastActivityAt: { lt: Date } } };
    const cutoff = args.where.lastActivityAt.lt;
    const expected = Date.now() - 30 * DAY;
    expect(Math.abs(cutoff.getTime() - expected)).toBeLessThan(5 * 1000); // within 5s
  });

  it('reuses cached tenant weights across leads', async () => {
    const thirtyFiveDaysAgo = new Date(Date.now() - 35 * DAY);
    mockLeadFindMany.mockResolvedValue([
      {
        id: 'lead-a',
        tenantId: 'tenant-x',
        score: 30,
        email: 'a@b.com',
        phone: null,
        name: null,
        organization: null,
        productInterests: [],
        tags: [],
        type: 'warm',
        lastActivityAt: thirtyFiveDaysAgo,
        scoreBreakdown: {},
      },
      {
        id: 'lead-b',
        tenantId: 'tenant-x',
        score: 30,
        email: 'c@d.com',
        phone: null,
        name: null,
        organization: null,
        productInterests: [],
        tags: [],
        type: 'warm',
        lastActivityAt: thirtyFiveDaysAgo,
        scoreBreakdown: {},
      },
    ]);
    mockTenantFindUnique.mockResolvedValue({
      config: { scoringWeights: { email: 40 } },
    });

    await processDecay(fakeJob());

    // Only one tenant lookup even though two leads share tenant-x.
    expect(mockTenantFindUnique).toHaveBeenCalledTimes(1);
    // Both leads are updated with email=40 × 0.5 = 20.
    expect(mockLeadUpdate).toHaveBeenCalledTimes(2);
    for (const call of mockLeadUpdate.mock.calls) {
      const data = (call[0] as { data: Record<string, unknown> }).data;
      expect(data['score']).toBe(20);
    }
  });
});
