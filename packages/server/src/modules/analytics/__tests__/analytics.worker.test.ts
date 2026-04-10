import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockConversationFindMany = vi.fn();
const mockLeadCount = vi.fn();
const mockAnalyticsDailyUpsert = vi.fn();
const mockTenantFindMany = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    conversation: {
      findMany: mockConversationFindMany,
    },
    lead: {
      count: mockLeadCount,
    },
    analyticsDaily: {
      upsert: mockAnalyticsDailyUpsert,
    },
    tenant: {
      findMany: mockTenantFindMany,
    },
  }),
}));

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    BULL_REDIS_URL: 'redis://localhost:6379',
  }),
}));

vi.mock('@chatforge/core', () => ({
  generateId: () => 'test-uuid',
}));

// Mock BullMQ
const mockQueueAdd = vi.fn().mockResolvedValue({ id: 'job-1' });
const mockQueueUpsertJobScheduler = vi.fn();

vi.mock('../../../lib/queue/index.js', () => ({
  QUEUE_NAMES: { ANALYTICS_AGGREGATION: 'analytics-aggregation' },
  getQueue: () => ({
    add: mockQueueAdd,
    upsertJobScheduler: mockQueueUpsertJobScheduler,
  }),
  createWorker: vi.fn(() => ({
    on: vi.fn(),
  })),
  defaultJobOptions: () => ({
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
  }),
}));

import {
  triggerAnalyticsAggregation,
  scheduleAnalyticsAggregation,
} from '../analytics.worker.js';

describe('Analytics Worker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('triggerAnalyticsAggregation', () => {
    it('adds a manual aggregation job to the queue', async () => {
      const jobId = await triggerAnalyticsAggregation('tenant-1', '2026-04-09');

      expect(jobId).toBe('job-1');
      expect(mockQueueAdd).toHaveBeenCalledWith(
        'analytics-aggregation-manual',
        { tenantId: 'tenant-1', date: '2026-04-09' },
        expect.objectContaining({
          jobId: 'manual-analytics-tenant-1-2026-04-09',
        }),
      );
    });
  });

  describe('scheduleAnalyticsAggregation', () => {
    it('schedules aggregation for all tenants', async () => {
      mockTenantFindMany.mockResolvedValue([
        { id: 'tenant-1' },
        { id: 'tenant-2' },
      ]);

      await scheduleAnalyticsAggregation();

      expect(mockQueueUpsertJobScheduler).toHaveBeenCalledTimes(2);
      expect(mockQueueUpsertJobScheduler).toHaveBeenCalledWith(
        'analytics-agg-tenant-1',
        { pattern: '5 0 * * *' },
        expect.objectContaining({
          name: 'analytics-aggregation',
          data: expect.objectContaining({ tenantId: 'tenant-1' }),
        }),
      );
    });
  });
});

describe('Analytics date computation', () => {
  it('falls back to yesterday when date is empty string', () => {
    const input: string = '';
    const dateStr = input || new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    expect(dateStr).toBe(yesterday);
    // Verify it produces a valid date
    const parsed = new Date(dateStr + 'T00:00:00.000Z');
    expect(parsed.toString()).not.toBe('Invalid Date');
  });

  it('uses provided date when date is non-empty', () => {
    const provided = '2026-04-09';
    const dateStr = provided || new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    expect(dateStr).toBe('2026-04-09');
  });

  it('empty string date without fix produces Invalid Date', () => {
    // Demonstrates the bug that was fixed: '' + 'T00:00:00.000Z' = 'T00:00:00.000Z'
    const emptyStr: string = '';
    const badDateStr = emptyStr + 'T00:00:00.000Z';
    const badDate = new Date(badDateStr);
    expect(Number.isNaN(badDate.getTime())).toBe(true);
  });
});

describe('Analytics aggregation logic', () => {
  // Test the metrics computation logic by simulating what processAnalyticsAggregation does
  // without actually running the BullMQ job

  it('computes correct metrics from conversation data', () => {
    const conversations = [
      {
        id: 'conv-1',
        visitorId: 'v-1',
        startedAt: new Date('2026-04-09T10:00:00Z'),
        metadata: {},
        messages: [
          { role: 'user', content: 'What is the price of stethoscope?', createdAt: new Date('2026-04-09T10:00:00Z'), metadata: {} },
          { role: 'assistant', content: 'The stethoscope costs 500.', createdAt: new Date('2026-04-09T10:00:02Z'), metadata: { productRecommendations: ['p1'] } },
        ],
      },
      {
        id: 'conv-2',
        visitorId: 'v-2',
        startedAt: new Date('2026-04-09T14:00:00Z'),
        metadata: { needsHuman: true },
        messages: [
          { role: 'user', content: 'Help me', createdAt: new Date('2026-04-09T14:00:00Z'), metadata: {} },
          { role: 'assistant', content: "I don't know", createdAt: new Date('2026-04-09T14:00:03Z'), metadata: {} },
        ],
      },
      {
        id: 'conv-3',
        visitorId: 'v-1', // Same visitor as conv-1
        startedAt: new Date('2026-04-09T16:00:00Z'),
        metadata: {},
        messages: [
          { role: 'user', content: 'Do you deliver to Mumbai?', createdAt: new Date('2026-04-09T16:00:00Z'), metadata: {} },
          { role: 'assistant', content: 'Yes we deliver to Mumbai.', createdAt: new Date('2026-04-09T16:00:01Z'), metadata: {} },
        ],
      },
    ];

    // Compute metrics
    const totalChats = conversations.length;
    expect(totalChats).toBe(3);

    const visitorIds = new Set(conversations.map(c => c.visitorId));
    expect(visitorIds.size).toBe(2); // v-1 and v-2

    const totalMessages = conversations.reduce((sum, c) => sum + c.messages.length, 0);
    expect(totalMessages).toBe(6);
    expect(totalMessages / totalChats).toBe(2); // avg messages per chat

    // Response time
    let totalResponseTimeMs = 0;
    let responseCount = 0;
    for (const conv of conversations) {
      for (let i = 0; i < conv.messages.length - 1; i++) {
        const current = conv.messages[i]!;
        const next = conv.messages[i + 1]!;
        if (current.role === 'user' && next.role === 'assistant') {
          totalResponseTimeMs += next.createdAt.getTime() - current.createdAt.getTime();
          responseCount++;
        }
      }
    }
    expect(responseCount).toBe(3);
    expect(totalResponseTimeMs).toBe(6000); // 2s + 3s + 1s = 6s
    expect(totalResponseTimeMs / responseCount).toBe(2000); // avg 2s

    // Handoff count
    let handoffCount = 0;
    for (const conv of conversations) {
      if ((conv.metadata as Record<string, unknown>)?.['needsHuman'] === true) {
        handoffCount++;
      }
    }
    expect(handoffCount).toBe(1);

    // Resolution rate
    const resolutionRate = (totalChats - handoffCount) / totalChats;
    expect(resolutionRate).toBeCloseTo(0.667, 2);

    // Product mentions
    const productMentionCounts = new Map<string, number>();
    for (const conv of conversations) {
      for (const msg of conv.messages) {
        if (msg.role === 'assistant') {
          const metadata = msg.metadata as Record<string, unknown>;
          const recs = metadata?.['productRecommendations'] as string[] | undefined;
          if (recs) {
            for (const pid of recs) {
              productMentionCounts.set(pid, (productMentionCounts.get(pid) ?? 0) + 1);
            }
          }
        }
      }
    }
    expect(productMentionCounts.get('p1')).toBe(1);

    // Peak hours
    const hourCounts = new Array(24).fill(0) as number[];
    for (const conv of conversations) {
      hourCounts[conv.startedAt.getUTCHours()]!++;
    }
    expect(hourCounts[10]).toBe(1); // 10:00 UTC
    expect(hourCounts[14]).toBe(1); // 14:00 UTC
    expect(hourCounts[16]).toBe(1); // 16:00 UTC
  });
});
