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

const mockHitDeleteMany = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    knowledgeHit: {
      deleteMany: mockHitDeleteMany,
    },
  }),
}));

vi.mock('../../../lib/queue/index.js', () => ({
  QUEUE_NAMES: { KNOWLEDGE_HIT_PURGE: 'knowledge-hit-purge' },
  getQueue: vi.fn(),
  createWorker: vi.fn(),
  defaultJobOptions: () => ({}),
}));

import {
  processKnowledgeHitPurge,
  KNOWLEDGE_HIT_RETENTION_MS,
} from '../knowledge-hit-purge.worker.js';

function job(cutoff?: string): Job<{ cutoff?: string }> {
  return { id: 'test-job', data: cutoff ? { cutoff } : {} } as unknown as Job<{
    cutoff?: string;
  }>;
}

describe('processKnowledgeHitPurge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHitDeleteMany.mockResolvedValue({ count: 0 });
  });

  it('uses the 90-day default cutoff', async () => {
    const before = Date.now();
    await processKnowledgeHitPurge(job());
    const after = Date.now();

    const call = mockHitDeleteMany.mock.calls[0]![0];
    const cutoff = call.where.retrievedAt.lt as Date;
    expect(cutoff.getTime()).toBeGreaterThanOrEqual(before - KNOWLEDGE_HIT_RETENTION_MS - 50);
    expect(cutoff.getTime()).toBeLessThanOrEqual(after - KNOWLEDGE_HIT_RETENTION_MS + 50);
  });

  it('respects an explicit cutoff from job data', async () => {
    const cutoffIso = '2026-01-01T00:00:00.000Z';
    await processKnowledgeHitPurge(job(cutoffIso));

    const call = mockHitDeleteMany.mock.calls[0]![0];
    expect((call.where.retrievedAt.lt as Date).toISOString()).toBe(cutoffIso);
  });

  it('reports deletedCount from the single deleteMany call', async () => {
    mockHitDeleteMany.mockResolvedValueOnce({ count: 137 });

    const result = await processKnowledgeHitPurge(job());

    expect(result.deletedCount).toBe(137);
    expect(mockHitDeleteMany).toHaveBeenCalledTimes(1);
  });

  it('is idempotent — running twice when nothing qualifies returns zero both times', async () => {
    mockHitDeleteMany.mockResolvedValue({ count: 0 });

    const first = await processKnowledgeHitPurge(job());
    const second = await processKnowledgeHitPurge(job());

    expect(first.deletedCount).toBe(0);
    expect(second.deletedCount).toBe(0);
    // Both runs completed cleanly, no exceptions.
    expect(mockHitDeleteMany).toHaveBeenCalledTimes(2);
  });
});
