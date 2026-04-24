import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Job } from 'bullmq';

vi.mock('pino', () => {
  const factory = () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  });
  return { default: factory, pino: factory };
});

const mockTenantFindMany = vi.fn();
const mockTenantDelete = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    tenant: {
      findMany: mockTenantFindMany,
      delete: mockTenantDelete,
    },
  }),
}));

vi.mock('../../../lib/queue/index.js', () => ({
  QUEUE_NAMES: { TENANT_PURGE: 'tenant-purge' },
  getQueue: vi.fn(),
  createWorker: vi.fn(),
  defaultJobOptions: () => ({}),
}));

import { processTenantPurge } from '../tenant-purge.worker.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function job(cutoff?: string): Job<{ cutoff?: string }> {
  return { id: 'test-job', data: cutoff ? { cutoff } : {} } as unknown as Job<{
    cutoff?: string;
  }>;
}

describe('processTenantPurge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTenantFindMany.mockResolvedValue([]);
    mockTenantDelete.mockResolvedValue({});
  });

  it('queries tenants with deletedAt older than 7 days from now (default cutoff)', async () => {
    const before = Date.now();
    await processTenantPurge(job());
    const after = Date.now();

    const call = mockTenantFindMany.mock.calls[0]![0];
    const cutoff = call.where.deletedAt.lt as Date;
    expect(cutoff.getTime()).toBeGreaterThanOrEqual(before - 7 * DAY_MS - 10);
    expect(cutoff.getTime()).toBeLessThanOrEqual(after - 7 * DAY_MS + 10);
    expect(call.where.deletedAt.not).toBeNull();
  });

  it('respects explicit cutoff from job data', async () => {
    const cutoffIso = '2026-01-01T00:00:00.000Z';
    await processTenantPurge(job(cutoffIso));
    const call = mockTenantFindMany.mock.calls[0]![0];
    expect((call.where.deletedAt.lt as Date).toISOString()).toBe(cutoffIso);
  });

  it('purges every candidate and returns counts', async () => {
    mockTenantFindMany.mockResolvedValueOnce([
      { id: 't1', slug: 'a', name: 'A', deletedAt: new Date(Date.now() - 8 * DAY_MS) },
      { id: 't2', slug: 'b', name: 'B', deletedAt: new Date(Date.now() - 9 * DAY_MS) },
    ]);

    const result = await processTenantPurge(job());

    expect(mockTenantDelete).toHaveBeenCalledTimes(2);
    expect(mockTenantDelete).toHaveBeenCalledWith({ where: { id: 't1' } });
    expect(mockTenantDelete).toHaveBeenCalledWith({ where: { id: 't2' } });
    expect(result).toEqual({ candidateCount: 2, purgedCount: 2, failedCount: 0 });
  });

  it('returns zero when no tenants qualify', async () => {
    mockTenantFindMany.mockResolvedValueOnce([]);
    const result = await processTenantPurge(job());
    expect(result).toEqual({ candidateCount: 0, purgedCount: 0, failedCount: 0 });
    expect(mockTenantDelete).not.toHaveBeenCalled();
  });

  it('continues after a single tenant\'s delete fails', async () => {
    mockTenantFindMany.mockResolvedValueOnce([
      { id: 't1', slug: 'a', name: 'A', deletedAt: new Date(Date.now() - 8 * DAY_MS) },
      { id: 't2', slug: 'b', name: 'B', deletedAt: new Date(Date.now() - 9 * DAY_MS) },
      { id: 't3', slug: 'c', name: 'C', deletedAt: new Date(Date.now() - 9 * DAY_MS) },
    ]);
    mockTenantDelete
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('FK constraint'))
      .mockResolvedValueOnce({});

    const result = await processTenantPurge(job());

    expect(mockTenantDelete).toHaveBeenCalledTimes(3);
    expect(result).toEqual({ candidateCount: 3, purgedCount: 2, failedCount: 1 });
  });

  it('does not delete tenants where deletedAt is recent (query filter)', async () => {
    // This is the contract — the filter is what keeps recent soft-deletes
    // safe. The test asserts the `lt: cutoff` math produces a Date in the
    // past; recent tenants simply won't show up in the Prisma result.
    await processTenantPurge(job());
    const call = mockTenantFindMany.mock.calls[0]![0];
    const cutoff = call.where.deletedAt.lt as Date;
    expect(cutoff.getTime()).toBeLessThan(Date.now());
  });
});
