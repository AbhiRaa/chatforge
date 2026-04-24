import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Database mock ──────────────────────────────────────────────────────────
const mockAnalyticsEventCreate = vi.fn();
const mockAnalyticsEventFindMany = vi.fn();
const mockAnalyticsEventCount = vi.fn();
const mockConversationCount = vi.fn();
const mockConversationGroupBy = vi.fn();
const mockConversationFindMany = vi.fn();
const mockKnowledgeDocumentCount = vi.fn();
const mockChatMessageFindMany = vi.fn();
const mockAnalyticsDailyFindMany = vi.fn();
const mockLeadCount = vi.fn();
const mockLeadFindMany = vi.fn();
const mockBotScheduleFindUnique = vi.fn();
const mockMessageFeedbackCount = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    analyticsEvent: {
      create: mockAnalyticsEventCreate,
      findMany: mockAnalyticsEventFindMany,
      count: mockAnalyticsEventCount,
    },
    conversation: {
      count: mockConversationCount,
      groupBy: mockConversationGroupBy,
      findMany: mockConversationFindMany,
    },
    knowledgeDocument: {
      count: mockKnowledgeDocumentCount,
    },
    chatMessage: {
      findMany: mockChatMessageFindMany,
    },
    analyticsDaily: {
      findMany: mockAnalyticsDailyFindMany,
    },
    lead: {
      count: mockLeadCount,
      findMany: mockLeadFindMany,
    },
    botSchedule: {
      findUnique: mockBotScheduleFindUnique,
    },
    messageFeedback: {
      count: mockMessageFeedbackCount,
    },
  }),
}));

vi.mock('@chatforge/core', () => ({
  generateId: () => 'test-uuid',
}));

import { AnalyticsService } from '../analytics.service.js';

const TENANT_ID = 'tenant-test-1';

describe('AnalyticsService', () => {
  let service: AnalyticsService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new AnalyticsService();
  });

  // ─── track ──────────────────────────────────────────────────────────

  describe('track', () => {
    it('creates an analytics event with correct data', async () => {
      const mockEvent = { id: 'test-uuid', tenantId: TENANT_ID, eventType: 'page_view', payload: { page: '/home' } };
      mockAnalyticsEventCreate.mockResolvedValue(mockEvent);

      const result = await service.track(TENANT_ID, {
        eventType: 'page_view',
        payload: { page: '/home' },
      });

      expect(mockAnalyticsEventCreate).toHaveBeenCalledWith({
        data: {
          id: 'test-uuid',
          tenantId: TENANT_ID,
          eventType: 'page_view',
          payload: { page: '/home' },
        },
      });
      expect(result).toEqual(mockEvent);
    });

    it('passes empty payload when not provided', async () => {
      mockAnalyticsEventCreate.mockResolvedValue({ id: 'test-uuid' });

      await service.track(TENANT_ID, { eventType: 'chat_start', payload: {} });

      expect(mockAnalyticsEventCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          eventType: 'chat_start',
          payload: {},
        }),
      });
    });
  });

  // ─── query ──────────────────────────────────────────────────────────

  describe('query', () => {
    it('returns events and total count for a date range', async () => {
      const mockEvents = [
        { id: 'e1', eventType: 'chat_start', payload: {}, createdAt: new Date('2026-04-01') },
        { id: 'e2', eventType: 'page_view', payload: {}, createdAt: new Date('2026-04-02') },
      ];
      mockAnalyticsEventFindMany.mockResolvedValue(mockEvents);
      mockAnalyticsEventCount.mockResolvedValue(2);

      const result = await service.query(TENANT_ID, {
        startDate: new Date('2026-04-01'),
        endDate: new Date('2026-04-30'),
      });

      expect(result.events).toHaveLength(2);
      expect(result.total).toBe(2);
      expect(mockAnalyticsEventFindMany).toHaveBeenCalledWith({
        where: {
          tenantId: TENANT_ID,
          createdAt: {
            gte: new Date('2026-04-01'),
            lte: new Date('2026-04-30'),
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
    });

    it('filters by eventType when provided', async () => {
      mockAnalyticsEventFindMany.mockResolvedValue([]);
      mockAnalyticsEventCount.mockResolvedValue(0);

      await service.query(TENANT_ID, {
        startDate: new Date('2026-04-01'),
        endDate: new Date('2026-04-30'),
        eventType: 'chat_start',
      });

      expect(mockAnalyticsEventFindMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          eventType: 'chat_start',
        }),
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
    });

    it('returns zero total when no events match', async () => {
      mockAnalyticsEventFindMany.mockResolvedValue([]);
      mockAnalyticsEventCount.mockResolvedValue(0);

      const result = await service.query(TENANT_ID, {
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-01-31'),
      });

      expect(result.events).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });

  // ─── getDashboardMetrics ──────────────────────────────────────────────

  describe('getDashboardMetrics', () => {
    it('returns correct metrics from database queries', async () => {
      // conversation.count is called 4x: totalChatsToday, totalChatsYesterday,
      // totalConversations, handoffsActive.
      mockConversationCount
        .mockResolvedValueOnce(15)   // totalChatsToday
        .mockResolvedValueOnce(10)   // totalChatsYesterday
        .mockResolvedValueOnce(100)  // totalConversations
        .mockResolvedValueOnce(2);   // handoffsActive

      mockConversationGroupBy.mockResolvedValue([
        { visitorId: 'v1' },
        { visitorId: 'v2' },
        { visitorId: 'v3' },
      ]);

      mockKnowledgeDocumentCount.mockResolvedValue(50);

      // Two conversations, three user→assistant pairs. Deltas: 2s, 4s, 3s → mean 3000.
      const base = new Date();
      const convA = 'conv-a';
      const convB = 'conv-b';
      mockChatMessageFindMany.mockResolvedValue([
        { conversationId: convA, role: 'user', createdAt: new Date(base.getTime() + 0) },
        { conversationId: convA, role: 'assistant', createdAt: new Date(base.getTime() + 2000) },
        { conversationId: convA, role: 'user', createdAt: new Date(base.getTime() + 5000) },
        { conversationId: convA, role: 'assistant', createdAt: new Date(base.getTime() + 9000) },
        { conversationId: convB, role: 'user', createdAt: new Date(base.getTime() + 1000) },
        { conversationId: convB, role: 'assistant', createdAt: new Date(base.getTime() + 4000) },
      ]);

      mockLeadCount.mockResolvedValueOnce(4).mockResolvedValueOnce(1);

      const metrics = await service.getDashboardMetrics(TENANT_ID);

      expect(metrics.totalChatsToday).toBe(15);
      expect(metrics.totalChatsYesterday).toBe(10);
      expect(metrics.activeVisitors).toBe(3);
      expect(metrics.totalDocuments).toBe(50);
      expect(metrics.totalConversations).toBe(100);
      expect(metrics.avgResponseTimeMs).toBe(3000);
      expect(metrics.leadsToday).toBe(4);
      expect(metrics.leadsYesterday).toBe(1);
      expect(metrics.handoffsActive).toBe(2);
    });

    it('ignores assistant messages not immediately preceded by a user message in the same conversation', async () => {
      mockConversationCount.mockResolvedValue(0);
      mockConversationGroupBy.mockResolvedValue([]);
      mockKnowledgeDocumentCount.mockResolvedValue(0);
      mockLeadCount.mockResolvedValue(0);

      const base = new Date();
      mockChatMessageFindMany.mockResolvedValue([
        // First message is assistant (no preceding user) — skipped.
        { conversationId: 'c1', role: 'assistant', createdAt: new Date(base.getTime() + 0) },
        // assistant→assistant — skipped.
        { conversationId: 'c1', role: 'assistant', createdAt: new Date(base.getTime() + 1000) },
        // user, then assistant in same conv → 2000 delta.
        { conversationId: 'c1', role: 'user', createdAt: new Date(base.getTime() + 2000) },
        { conversationId: 'c1', role: 'assistant', createdAt: new Date(base.getTime() + 4000) },
        // Different conversation boundary — user in c1 followed by assistant in c2, should skip.
        { conversationId: 'c1', role: 'user', createdAt: new Date(base.getTime() + 5000) },
        { conversationId: 'c2', role: 'assistant', createdAt: new Date(base.getTime() + 6000) },
      ]);

      const metrics = await service.getDashboardMetrics(TENANT_ID);

      expect(metrics.avgResponseTimeMs).toBe(2000);
    });

    it('returns zero avg response time when no recent messages exist', async () => {
      mockConversationCount.mockResolvedValue(0);
      mockConversationGroupBy.mockResolvedValue([]);
      mockKnowledgeDocumentCount.mockResolvedValue(0);
      mockChatMessageFindMany.mockResolvedValue([]);
      mockLeadCount.mockResolvedValue(0);

      const metrics = await service.getDashboardMetrics(TENANT_ID);

      expect(metrics.totalChatsToday).toBe(0);
      expect(metrics.totalChatsYesterday).toBe(0);
      expect(metrics.avgResponseTimeMs).toBe(0);
      expect(metrics.activeVisitors).toBe(0);
      expect(metrics.totalDocuments).toBe(0);
      expect(metrics.totalConversations).toBe(0);
      expect(metrics.leadsToday).toBe(0);
      expect(metrics.leadsYesterday).toBe(0);
      expect(metrics.handoffsActive).toBe(0);
    });

    it('queries with correct time boundaries and scopes', async () => {
      mockConversationCount.mockResolvedValue(0);
      mockConversationGroupBy.mockResolvedValue([]);
      mockKnowledgeDocumentCount.mockResolvedValue(0);
      mockChatMessageFindMany.mockResolvedValue([]);
      mockLeadCount.mockResolvedValue(0);

      await service.getDashboardMetrics(TENANT_ID);

      // totalChatsToday
      expect(mockConversationCount).toHaveBeenCalledWith({
        where: { tenantId: TENANT_ID, startedAt: { gte: expect.any(Date) } },
      });

      // totalChatsYesterday
      expect(mockConversationCount).toHaveBeenCalledWith({
        where: {
          tenantId: TENANT_ID,
          startedAt: { gte: expect.any(Date), lt: expect.any(Date) },
        },
      });

      // handoffsActive — metadata JSON filter + open + < 24h old
      expect(mockConversationCount).toHaveBeenCalledWith({
        where: expect.objectContaining({
          tenantId: TENANT_ID,
          endedAt: null,
          metadata: { path: ['needsHuman'], equals: true },
        }),
      });

      // chat messages fetched scoped today, ordered by conversationId/createdAt
      expect(mockChatMessageFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            conversation: { tenantId: TENANT_ID },
            createdAt: { gte: expect.any(Date) },
          }),
          orderBy: [{ conversationId: 'asc' }, { createdAt: 'asc' }],
          take: 1000,
        }),
      );

      // leadsToday + leadsYesterday both tenant-scoped
      expect(mockLeadCount).toHaveBeenCalledWith({
        where: { tenantId: TENANT_ID, createdAt: { gte: expect.any(Date) } },
      });
      expect(mockLeadCount).toHaveBeenCalledWith({
        where: {
          tenantId: TENANT_ID,
          createdAt: { gte: expect.any(Date), lt: expect.any(Date) },
        },
      });
    });
  });

  // ─── getChatsOverTime ─────────────────────────────────────────────────

  describe('getChatsOverTime', () => {
    it('returns daily counts for the specified period', async () => {
      const today = new Date();
      const todayStr = today.toISOString().split('T')[0]!;
      const yesterdayDate = new Date(today);
      yesterdayDate.setDate(yesterdayDate.getDate() - 1);
      const yesterdayStr = yesterdayDate.toISOString().split('T')[0]!;

      mockConversationFindMany.mockResolvedValue([
        { startedAt: yesterdayDate },
        { startedAt: yesterdayDate },
        { startedAt: today },
      ]);

      const result = await service.getChatsOverTime(TENANT_ID, 3);

      // Should have 4 entries (day 0 through day 3 inclusive)
      expect(result.length).toBe(4);

      // Find yesterday's entry and today's entry
      const yesterdayEntry = result.find((r) => r.date === yesterdayStr);
      const todayEntry = result.find((r) => r.date === todayStr);

      expect(yesterdayEntry?.count).toBe(2);
      expect(todayEntry?.count).toBe(1);
    });

    it('defaults to 30 days when no days parameter given', async () => {
      mockConversationFindMany.mockResolvedValue([]);

      const result = await service.getChatsOverTime(TENANT_ID);

      // 30 days + today = 31 entries
      expect(result.length).toBe(31);
    });

    it('returns zero counts when no conversations exist', async () => {
      mockConversationFindMany.mockResolvedValue([]);

      const result = await service.getChatsOverTime(TENANT_ID, 7);

      // All entries should have count 0
      for (const point of result) {
        expect(point.count).toBe(0);
      }
      expect(result.length).toBe(8); // 7 days + today
    });

    it('returns entries sorted by date ascending', async () => {
      mockConversationFindMany.mockResolvedValue([]);

      const result = await service.getChatsOverTime(TENANT_ID, 5);

      for (let i = 1; i < result.length; i++) {
        expect(result[i]!.date > result[i - 1]!.date).toBe(true);
      }
    });
  });

  // ─── getLeadsOverTime ─────────────────────────────────────────────────

  describe('getLeadsOverTime', () => {
    it('returns daily lead counts for the specified period', async () => {
      const today = new Date();
      const todayStr = today.toISOString().split('T')[0]!;
      const yesterdayDate = new Date(today);
      yesterdayDate.setDate(yesterdayDate.getDate() - 1);
      const yesterdayStr = yesterdayDate.toISOString().split('T')[0]!;

      mockLeadFindMany.mockResolvedValue([
        { createdAt: yesterdayDate },
        { createdAt: today },
        { createdAt: today },
      ]);

      const result = await service.getLeadsOverTime(TENANT_ID, 3);

      expect(result.length).toBe(4);
      expect(result.find((r) => r.date === yesterdayStr)?.count).toBe(1);
      expect(result.find((r) => r.date === todayStr)?.count).toBe(2);
    });

    it('returns zeros when no leads exist', async () => {
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getLeadsOverTime(TENANT_ID, 7);

      expect(result.length).toBe(8);
      for (const point of result) {
        expect(point.count).toBe(0);
      }
    });

    it('defaults to 30 days', async () => {
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getLeadsOverTime(TENANT_ID);

      expect(result.length).toBe(31);
    });
  });

  // ─── getHandoffsOverTime ──────────────────────────────────────────────

  describe('getHandoffsOverTime', () => {
    it('returns daily handoff counts for conversations with needsHuman metadata', async () => {
      const today = new Date();
      const todayStr = today.toISOString().split('T')[0]!;
      const yesterdayDate = new Date(today);
      yesterdayDate.setDate(yesterdayDate.getDate() - 1);
      const yesterdayStr = yesterdayDate.toISOString().split('T')[0]!;

      mockConversationFindMany.mockResolvedValue([
        { startedAt: yesterdayDate },
        { startedAt: yesterdayDate },
        { startedAt: today },
      ]);

      const result = await service.getHandoffsOverTime(TENANT_ID, 3);

      expect(result.length).toBe(4);
      expect(result.find((r) => r.date === yesterdayStr)?.count).toBe(2);
      expect(result.find((r) => r.date === todayStr)?.count).toBe(1);
    });

    it('filters by metadata.needsHuman=true in the Prisma query', async () => {
      mockConversationFindMany.mockResolvedValue([]);

      await service.getHandoffsOverTime(TENANT_ID, 5);

      const calledWith = mockConversationFindMany.mock.calls[0]![0] as {
        where: { metadata?: { path: string[]; equals: boolean } };
      };
      expect(calledWith.where.metadata).toEqual({
        path: ['needsHuman'],
        equals: true,
      });
    });

    it('returns zeros when no handoffs fired', async () => {
      mockConversationFindMany.mockResolvedValue([]);

      const result = await service.getHandoffsOverTime(TENANT_ID, 7);

      expect(result.length).toBe(8);
      for (const point of result) {
        expect(point.count).toBe(0);
      }
    });
  });

  // ─── getPopularQuestions ──────────────────────────────────────────────

  describe('getPopularQuestions', () => {
    it('merges and sorts keyword counts from the last 7 days', async () => {
      mockAnalyticsDailyFindMany.mockResolvedValue([
        {
          topQuestions: [
            { question: 'stethoscope', count: 5 },
            { question: 'gloves', count: 3 },
          ],
        },
        {
          topQuestions: [
            { question: 'stethoscope', count: 7 },
            { question: 'masks', count: 4 },
            { question: 'gloves', count: 2 },
          ],
        },
      ]);

      const result = await service.getPopularQuestions(TENANT_ID);

      // stethoscope: 5+7=12, gloves: 3+2=5, masks: 4
      expect(result[0]).toEqual({ question: 'stethoscope', count: 12 });
      expect(result[1]).toEqual({ question: 'gloves', count: 5 });
      expect(result[2]).toEqual({ question: 'masks', count: 4 });
    });

    it('respects the limit parameter', async () => {
      mockAnalyticsDailyFindMany.mockResolvedValue([
        {
          topQuestions: [
            { question: 'a', count: 10 },
            { question: 'b', count: 8 },
            { question: 'c', count: 6 },
            { question: 'd', count: 4 },
            { question: 'e', count: 2 },
          ],
        },
      ]);

      const result = await service.getPopularQuestions(TENANT_ID, 3);

      expect(result).toHaveLength(3);
      expect(result[0]!.question).toBe('a');
      expect(result[2]!.question).toBe('c');
    });

    it('returns empty array when no analytics data exists', async () => {
      mockAnalyticsDailyFindMany.mockResolvedValue([]);

      const result = await service.getPopularQuestions(TENANT_ID);

      expect(result).toEqual([]);
    });

    it('queries the last 7 days of analytics data', async () => {
      mockAnalyticsDailyFindMany.mockResolvedValue([]);

      await service.getPopularQuestions(TENANT_ID);

      expect(mockAnalyticsDailyFindMany).toHaveBeenCalledWith({
        where: { tenantId: TENANT_ID },
        orderBy: { date: 'desc' },
        take: 7,
        select: { topQuestions: true },
      });
    });

    it('handles duplicate questions across days correctly', async () => {
      mockAnalyticsDailyFindMany.mockResolvedValue([
        { topQuestions: [{ question: 'price', count: 3 }] },
        { topQuestions: [{ question: 'price', count: 3 }] },
        { topQuestions: [{ question: 'price', count: 3 }] },
      ]);

      const result = await service.getPopularQuestions(TENANT_ID);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({ question: 'price', count: 9 });
    });
  });

  // ─── getBusiestHours ──────────────────────────────────────────────────
  //
  // Hour buckets are computed in the tenant's `BotSchedule.timezone` (UTC
  // fallback). Timestamps in the fixtures are explicit UTC (`Z` suffix) so
  // the expected bucket is deterministic regardless of the Node process tz.

  describe('getBusiestHours', () => {
    beforeEach(() => {
      mockBotScheduleFindUnique.mockReset();
      mockBotScheduleFindUnique.mockResolvedValue(null); // defaults to UTC
    });

    it('counts conversations by hour of day (UTC default)', async () => {
      mockConversationFindMany.mockResolvedValue([
        { startedAt: new Date('2026-04-10T10:00:00Z') },
        { startedAt: new Date('2026-04-10T10:30:00Z') },
        { startedAt: new Date('2026-04-10T14:00:00Z') },
        { startedAt: new Date('2026-04-11T10:15:00Z') },
      ]);

      const result = await service.getBusiestHours(TENANT_ID);

      expect(result).toHaveLength(24);
      expect(result[10]!.count).toBe(3);
      expect(result[14]!.count).toBe(1);
      expect(result[0]!.count).toBe(0);
      expect(result[23]!.count).toBe(0);
    });

    it('buckets by BotSchedule.timezone (Asia/Kolkata, UTC+05:30)', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'Asia/Kolkata' });
      // UTC 05:00 = IST 10:30 → hour 10 in IST.
      // UTC 10:00 = IST 15:30 → hour 15 in IST.
      // UTC 23:00 = IST 04:30 next day → hour 4 in IST.
      mockConversationFindMany.mockResolvedValue([
        { startedAt: new Date('2026-04-10T05:00:00Z') },
        { startedAt: new Date('2026-04-10T05:15:00Z') },
        { startedAt: new Date('2026-04-10T10:00:00Z') },
        { startedAt: new Date('2026-04-10T23:00:00Z') },
      ]);

      const result = await service.getBusiestHours(TENANT_ID);

      expect(result[10]!.count).toBe(2);
      expect(result[15]!.count).toBe(1);
      expect(result[4]!.count).toBe(1);
      // And nothing at UTC-equivalent positions
      expect(result[5]!.count).toBe(0);
      expect(result[23]!.count).toBe(0);
    });

    it('normalises midnight (en-US `hour: numeric` emits "24") to hour 0', async () => {
      // Asia/Kolkata midnight = UTC 18:30 on the previous day.
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'Asia/Kolkata' });
      mockConversationFindMany.mockResolvedValue([
        { startedAt: new Date('2026-04-10T18:30:00Z') },
      ]);

      const result = await service.getBusiestHours(TENANT_ID);

      expect(result[0]!.count).toBe(1);
      expect(result.every((r) => r.hour >= 0 && r.hour < 24)).toBe(true);
    });

    it('returns 24 entries (one per hour) even with no data', async () => {
      mockConversationFindMany.mockResolvedValue([]);

      const result = await service.getBusiestHours(TENANT_ID);

      expect(result).toHaveLength(24);
      for (const entry of result) {
        expect(entry.count).toBe(0);
        expect(entry.hour).toBeGreaterThanOrEqual(0);
        expect(entry.hour).toBeLessThan(24);
      }
    });

    it('returns hours in order 0-23', async () => {
      mockConversationFindMany.mockResolvedValue([]);

      const result = await service.getBusiestHours(TENANT_ID);

      for (let i = 0; i < 24; i++) {
        expect(result[i]!.hour).toBe(i);
      }
    });

    it('respects the days parameter when computing the start date', async () => {
      mockConversationFindMany.mockResolvedValue([]);

      const before = Date.now();
      await service.getBusiestHours(TENANT_ID, 7);
      const after = Date.now();

      expect(mockConversationFindMany).toHaveBeenCalledOnce();
      const call = mockConversationFindMany.mock.calls[0]![0] as {
        where: { startedAt: { gte: Date } };
      };
      const startDate = call.where.startedAt.gte;
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      expect(startDate.getTime()).toBeGreaterThanOrEqual(before - sevenDaysMs - 1000);
      expect(startDate.getTime()).toBeLessThanOrEqual(after - sevenDaysMs + 1000);
    });
  });

  // ─── getDailyAggregates ───────────────────────────────────────────────

  describe('getDailyAggregates', () => {
    it('returns analytics daily records for the given period', async () => {
      const mockData = [
        { id: 'ad-1', tenantId: TENANT_ID, date: new Date('2026-04-09'), totalChats: 15 },
        { id: 'ad-2', tenantId: TENANT_ID, date: new Date('2026-04-10'), totalChats: 20 },
      ];
      mockAnalyticsDailyFindMany.mockResolvedValue(mockData);

      const result = await service.getDailyAggregates(TENANT_ID, 7);

      expect(result).toEqual(mockData);
      expect(mockAnalyticsDailyFindMany).toHaveBeenCalledWith({
        where: {
          tenantId: TENANT_ID,
          date: { gte: expect.any(Date) },
        },
        orderBy: { date: 'asc' },
      });
    });

    it('defaults to 30 days when no days parameter given', async () => {
      mockAnalyticsDailyFindMany.mockResolvedValue([]);

      await service.getDailyAggregates(TENANT_ID);

      const call = mockAnalyticsDailyFindMany.mock.calls[0]![0];
      const startDate = call.where.date.gte as Date;
      const now = new Date();
      const diffDays = Math.round((now.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
      expect(diffDays).toBe(30);
    });

    it('returns empty array when no aggregates exist', async () => {
      mockAnalyticsDailyFindMany.mockResolvedValue([]);

      const result = await service.getDailyAggregates(TENANT_ID);

      expect(result).toEqual([]);
    });
  });

  // ─── getDeltas ──────────────────────────────────────────────────────
  //
  // Deltas aggregate the last 7 days of conversations/leads/handoffs in the
  // tenant's timezone. "now" is injected so fixtures can pin the clock.
  describe('getDeltas', () => {
    // Pin now to 2026-04-22T15:00:00Z — which is the same UTC date for UTC
    // and for Asia/Kolkata (UTC+05:30, local 20:30 on 2026-04-22).
    const NOW = new Date('2026-04-22T15:00:00Z');

    function d(iso: string): Date {
      return new Date(iso);
    }

    beforeEach(() => {
      mockBotScheduleFindUnique.mockReset();
      mockConversationFindMany.mockReset();
      mockLeadFindMany.mockReset();
      mockMessageFeedbackCount.mockReset();
      mockMessageFeedbackCount.mockResolvedValue(0);
      mockConversationCount.mockReset();
      mockConversationCount.mockResolvedValue(0);
      mockLeadCount.mockReset();
      mockLeadCount.mockResolvedValue(0);
      mockAnalyticsEventCount.mockReset();
      mockAnalyticsEventCount.mockResolvedValue(0);
    });

    it('returns zeroed windows with deltaPercent=0 for a tenant with no activity', async () => {
      mockBotScheduleFindUnique.mockResolvedValue(null);
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.timezone).toBe('UTC');
      expect(result.conversations).toEqual({
        today: 0,
        yesterday: 0,
        deltaPercent: 0,
        sparkline: [0, 0, 0, 0, 0, 0, 0],
      });
      expect(result.leads.sparkline).toEqual([0, 0, 0, 0, 0, 0, 0]);
      expect(result.handoffs.sparkline).toEqual([0, 0, 0, 0, 0, 0, 0]);
    });

    it('buckets timestamps by local calendar date and computes today/yesterday deltas in UTC', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      // 3 today (2026-04-22), 2 yesterday (2026-04-21), 1 six days ago (2026-04-16).
      mockConversationFindMany.mockResolvedValueOnce([
        { startedAt: d('2026-04-22T01:00:00Z') },
        { startedAt: d('2026-04-22T10:00:00Z') },
        { startedAt: d('2026-04-22T14:59:59Z') },
        { startedAt: d('2026-04-21T00:30:00Z') },
        { startedAt: d('2026-04-21T23:59:00Z') },
        { startedAt: d('2026-04-16T10:00:00Z') },
      ]);
      // Handoff subset (for conversations): none.
      mockConversationFindMany.mockResolvedValueOnce([]);
      // Closed-durations for sessionDuration stats: none.
      mockConversationFindMany.mockResolvedValueOnce([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.conversations.today).toBe(3);
      expect(result.conversations.yesterday).toBe(2);
      // (3-2)/2 = 50%.
      expect(result.conversations.deltaPercent).toBe(50);
      // oldest-first: 2026-04-16..2026-04-22 → [1, 0, 0, 0, 0, 2, 3].
      expect(result.conversations.sparkline).toEqual([1, 0, 0, 0, 0, 2, 3]);
    });

    it('honors BotSchedule.timezone when bucketing (Asia/Kolkata, UTC+05:30)', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'Asia/Kolkata' });
      // NOW = 2026-04-22T15:00:00Z = 2026-04-22T20:30+05:30 (today IST).
      // Timestamps designed to land on different local dates vs UTC.
      mockConversationFindMany.mockResolvedValueOnce([
        // 2026-04-21T20:00Z = 2026-04-22T01:30 IST → TODAY (IST), YESTERDAY (UTC).
        { startedAt: d('2026-04-21T20:00:00Z') },
        // 2026-04-22T00:00Z = 2026-04-22T05:30 IST → TODAY (IST), TODAY (UTC).
        { startedAt: d('2026-04-22T00:00:00Z') },
        // 2026-04-20T19:00Z = 2026-04-21T00:30 IST → YESTERDAY (IST), TWO-DAYS-AGO (UTC).
        { startedAt: d('2026-04-20T19:00:00Z') },
      ]);
      mockConversationFindMany.mockResolvedValueOnce([]);
      mockConversationFindMany.mockResolvedValueOnce([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.timezone).toBe('Asia/Kolkata');
      expect(result.conversations.today).toBe(2);
      expect(result.conversations.yesterday).toBe(1);
      expect(result.conversations.deltaPercent).toBe(100);
    });

    it('returns deltaPercent=null when yesterday baseline is zero but today has activity', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValueOnce([
        { startedAt: d('2026-04-22T10:00:00Z') },
        { startedAt: d('2026-04-22T11:00:00Z') },
      ]);
      mockConversationFindMany.mockResolvedValueOnce([]);
      mockConversationFindMany.mockResolvedValueOnce([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.conversations.today).toBe(2);
      expect(result.conversations.yesterday).toBe(0);
      expect(result.conversations.deltaPercent).toBeNull();
    });

    it('returns deltaPercent=0 when both today and yesterday are zero', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValueOnce([
        { startedAt: d('2026-04-18T10:00:00Z') }, // 4 days ago, doesn't affect today/yesterday.
      ]);
      mockConversationFindMany.mockResolvedValueOnce([]);
      mockConversationFindMany.mockResolvedValueOnce([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.conversations.today).toBe(0);
      expect(result.conversations.yesterday).toBe(0);
      expect(result.conversations.deltaPercent).toBe(0);
    });

    it('returns a negative delta when yesterday exceeded today', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValueOnce([
        { startedAt: d('2026-04-22T09:00:00Z') },
        { startedAt: d('2026-04-21T09:00:00Z') },
        { startedAt: d('2026-04-21T10:00:00Z') },
        { startedAt: d('2026-04-21T11:00:00Z') },
        { startedAt: d('2026-04-21T12:00:00Z') },
      ]);
      mockConversationFindMany.mockResolvedValueOnce([]);
      mockConversationFindMany.mockResolvedValueOnce([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.conversations.today).toBe(1);
      expect(result.conversations.yesterday).toBe(4);
      expect(result.conversations.deltaPercent).toBe(-75);
    });

    it('scopes all source queries by tenantId with a 7-day lower bound', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);

      await service.getDeltas(TENANT_ID, NOW);

      const sevenDaysAgo = new Date(NOW.getTime() - 7 * 24 * 60 * 60 * 1000);

      // Conversation findMany is called 3 times: all + handoffs (by startedAt)
      // + closed-durations (by endedAt).
      expect(mockConversationFindMany).toHaveBeenCalledTimes(3);
      for (let i = 0; i < 2; i++) {
        const call = mockConversationFindMany.mock.calls[i]![0];
        expect(call.where.tenantId).toBe(TENANT_ID);
        expect((call.where.startedAt.gte as Date).getTime()).toBe(
          sevenDaysAgo.getTime(),
        );
      }
      // The second conversation call also carries the handoff metadata filter.
      const handoffCall = mockConversationFindMany.mock.calls[1]![0];
      expect(handoffCall.where.metadata).toEqual({
        path: ['needsHuman'],
        equals: true,
      });

      // The third call windows by endedAt for closed-session-duration stats.
      const durationCall = mockConversationFindMany.mock.calls[2]![0];
      expect(durationCall.where.tenantId).toBe(TENANT_ID);
      expect((durationCall.where.endedAt.gte as Date).getTime()).toBe(
        sevenDaysAgo.getTime(),
      );

      const leadCall = mockLeadFindMany.mock.calls[0]![0];
      expect(leadCall.where.tenantId).toBe(TENANT_ID);
      expect((leadCall.where.createdAt.gte as Date).getTime()).toBe(
        sevenDaysAgo.getTime(),
      );
    });

    it('accepts windowDays to shift the lower bound (30-day window)', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);

      await service.getDeltas(TENANT_ID, NOW, 30);

      const thirtyDaysAgo = new Date(NOW.getTime() - 30 * 24 * 60 * 60 * 1000);

      const leadCall = mockLeadFindMany.mock.calls[0]![0];
      expect((leadCall.where.createdAt.gte as Date).getTime()).toBe(
        thirtyDaysAgo.getTime(),
      );

      const convCall = mockConversationFindMany.mock.calls[0]![0];
      expect((convCall.where.startedAt.gte as Date).getTime()).toBe(
        thirtyDaysAgo.getTime(),
      );
    });

    it('falls back to UTC when BotSchedule is missing (typical for tenants without schedule configured)', async () => {
      mockBotScheduleFindUnique.mockResolvedValue(null);
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.timezone).toBe('UTC');
    });

    it('does not include data from >7 days ago in the sparkline', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      // 7 days from 2026-04-22 is 2026-04-16 — anything earlier was already
      // filtered out at the DB layer, so the service shouldn't see it. We
      // nonetheless assert the service tolerates a row on the edge.
      mockConversationFindMany.mockResolvedValueOnce([
        { startedAt: d('2026-04-16T00:00:01Z') },
        { startedAt: d('2026-04-22T12:00:00Z') },
      ]);
      mockConversationFindMany.mockResolvedValueOnce([]);
      mockConversationFindMany.mockResolvedValueOnce([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.conversations.sparkline.reduce((a, b) => a + b, 0)).toBe(2);
    });

    it('returns zeroed sessionDuration stats when no closed conversations exist', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.sessionDuration).toEqual({
        avgSessionSec: 0,
        medianSessionSec: 0,
        count: 0,
      });
    });

    it('computes avg and median session duration from closed conversations', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValueOnce([]); // all (startedAt)
      mockConversationFindMany.mockResolvedValueOnce([]); // handoffs
      // Closed durations: [60, 120, 180, 240, 300] → avg=180, median=180.
      mockConversationFindMany.mockResolvedValueOnce([
        { durationSec: 60 },
        { durationSec: 120 },
        { durationSec: 180 },
        { durationSec: 240 },
        { durationSec: 300 },
      ]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.sessionDuration.count).toBe(5);
      expect(result.sessionDuration.avgSessionSec).toBe(180);
      expect(result.sessionDuration.medianSessionSec).toBe(180);
    });

    it('median is robust to outliers (handoff/long sessions)', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValueOnce([]);
      mockConversationFindMany.mockResolvedValueOnce([]);
      // 4 short + 1 outlier → mean pulled up, median stable.
      mockConversationFindMany.mockResolvedValueOnce([
        { durationSec: 30 },
        { durationSec: 40 },
        { durationSec: 50 },
        { durationSec: 60 },
        { durationSec: 6000 },
      ]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.sessionDuration.medianSessionSec).toBe(50);
      expect(result.sessionDuration.avgSessionSec).toBeGreaterThan(1000);
    });

    it('averages the two middle values for even-count datasets', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValueOnce([]);
      mockConversationFindMany.mockResolvedValueOnce([]);
      // Even count → median = (100 + 200) / 2 = 150.
      mockConversationFindMany.mockResolvedValueOnce([
        { durationSec: 50 },
        { durationSec: 100 },
        { durationSec: 200 },
        { durationSec: 400 },
      ]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.sessionDuration.medianSessionSec).toBe(150);
    });

    it('returns positiveRate=null when no feedback has been left', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);
      mockMessageFeedbackCount.mockResolvedValue(0);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.feedback).toEqual({
        positive: 0,
        negative: 0,
        total: 0,
        positiveRate: null,
      });
    });

    it('computes positive/negative feedback counts + positiveRate', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);
      // First call = positive rating, second = negative rating.
      mockMessageFeedbackCount
        .mockResolvedValueOnce(18)
        .mockResolvedValueOnce(2);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.feedback.positive).toBe(18);
      expect(result.feedback.negative).toBe(2);
      expect(result.feedback.total).toBe(20);
      expect(result.feedback.positiveRate).toBeCloseTo(0.9, 5);
    });

    it('windows feedback by createdAt with a 7-day lower bound', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);
      mockMessageFeedbackCount.mockResolvedValue(0);

      await service.getDeltas(TENANT_ID, NOW);

      const sevenDaysAgo = new Date(NOW.getTime() - 7 * 24 * 60 * 60 * 1000);

      expect(mockMessageFeedbackCount).toHaveBeenCalledTimes(2);
      for (const call of mockMessageFeedbackCount.mock.calls) {
        expect(call[0].where.tenantId).toBe(TENANT_ID);
        expect((call[0].where.createdAt.gte as Date).getTime()).toBe(
          sevenDaysAgo.getTime(),
        );
      }
      const ratings = mockMessageFeedbackCount.mock.calls.map(
        (c) => c[0].where.rating,
      );
      expect(ratings).toEqual(expect.arrayContaining([1, -1]));
    });

    it('returns zeroed 4-stage funnel when tenant has no data', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);
      mockConversationCount.mockResolvedValue(0);
      mockLeadCount.mockResolvedValue(0);
      mockAnalyticsEventCount.mockResolvedValue(0);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.funnel.stages).toHaveLength(4);
      expect(result.funnel.stages.map((s) => s.name)).toEqual([
        'visited',
        'engaged',
        'captured',
        'converted',
      ]);
      expect(result.funnel.stages.every((s) => s.count === 0)).toBe(true);
      // All conversionFromPrevious are null: first stage by definition, rest
      // because the previous stage's count was 0.
      expect(result.funnel.stages.every((s) => s.conversionFromPrevious === null)).toBe(true);
    });

    it('computes funnel counts and conversion fractions', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);
      mockAnalyticsEventCount.mockResolvedValue(500); // visited
      mockConversationCount.mockResolvedValue(100); // engaged
      mockLeadCount
        .mockResolvedValueOnce(20) // captured
        .mockResolvedValueOnce(5); // converted

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.funnel.stages[0]!).toMatchObject({
        name: 'visited',
        count: 500,
        conversionFromPrevious: null,
      });
      expect(result.funnel.stages[1]!).toMatchObject({
        name: 'engaged',
        count: 100,
      });
      expect(result.funnel.stages[1]!.conversionFromPrevious).toBeCloseTo(0.2);
      expect(result.funnel.stages[2]!).toMatchObject({
        name: 'captured',
        count: 20,
      });
      expect(result.funnel.stages[2]!.conversionFromPrevious).toBeCloseTo(0.2);
      expect(result.funnel.stages[3]!).toMatchObject({
        name: 'converted',
        count: 5,
      });
      expect(result.funnel.stages[3]!.conversionFromPrevious).toBeCloseTo(0.25);
    });

    it('returns null conversion when previous stage is zero but current is not', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);
      mockAnalyticsEventCount.mockResolvedValue(0); // visited = 0
      mockConversationCount.mockResolvedValue(0); // engaged = 0
      mockLeadCount.mockResolvedValue(3); // captured = 3, converted = 3

      const result = await service.getDeltas(TENANT_ID, NOW);

      // captured with engaged=0 → null (no meaningful ratio)
      const captured = result.funnel.stages.find((s) => s.name === 'captured')!;
      expect(captured.count).toBe(3);
      expect(captured.conversionFromPrevious).toBeNull();
    });

    it('queries AnalyticsEvent with widget-visit filter for the Visited stage', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);
      mockAnalyticsEventCount.mockResolvedValue(42);

      const result = await service.getDeltas(TENANT_ID, NOW);

      const sevenDaysAgo = new Date(NOW.getTime() - 7 * 24 * 60 * 60 * 1000);

      expect(mockAnalyticsEventCount).toHaveBeenCalledTimes(1);
      const call = mockAnalyticsEventCount.mock.calls[0]![0];
      expect(call.where.tenantId).toBe(TENANT_ID);
      expect(call.where.eventType).toBe('widget-visit');
      expect((call.where.createdAt.gte as Date).getTime()).toBe(sevenDaysAgo.getTime());

      // Count flows through into the Visited stage.
      const visited = result.funnel.stages.find((s) => s.name === 'visited')!;
      expect(visited.count).toBe(42);
    });

    it('Engaged counts conversations with ANY role=user message, including contact-form-response receipts (TODO-220)', async () => {
      // Commit 11 regression guard: the Engaged funnel stage must count a
      // conversation whose only user-role row is a contact-form-response
      // receipt. Tracker go-ahead note explicitly requires this — a visitor
      // who submits the form without a prior chat message DID interact and
      // should land in Engaged. The where clause `role: 'user'` (no
      // metadata filter) already satisfies this; this test asserts the
      // clause isn't accidentally narrowed.
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);
      mockAnalyticsEventCount.mockResolvedValue(0);
      mockConversationCount.mockResolvedValue(7);
      mockLeadCount.mockResolvedValue(0);

      await service.getDeltas(TENANT_ID, NOW);

      const engagedCall = mockConversationCount.mock.calls.find((c) => {
        const where = (c[0] as { where?: { messages?: unknown } })?.where;
        return where && 'messages' in where;
      });
      expect(engagedCall).toBeDefined();
      const clause = (engagedCall![0] as {
        where: { messages: { some: { role: string; metadata?: unknown } } };
      }).where;
      expect(clause.messages.some.role).toBe('user');
      expect(clause.messages.some.metadata).toBeUndefined();
    });

    it('Engaged conversionFromPrevious = Engaged / Visited when Visited > 0', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);
      mockAnalyticsEventCount.mockResolvedValue(500); // visited
      mockConversationCount.mockResolvedValue(125); // engaged
      mockLeadCount.mockResolvedValue(0);

      const result = await service.getDeltas(TENANT_ID, NOW);

      const engaged = result.funnel.stages.find((s) => s.name === 'engaged')!;
      expect(engaged.count).toBe(125);
      // 125 / 500 = 0.25
      expect(engaged.conversionFromPrevious).toBeCloseTo(0.25);
    });

    it('Engaged conversionFromPrevious = null when Visited = 0 (graceful pre-deploy state)', async () => {
      // Simulates a tenant whose widget does not yet emit visit beacons.
      // We must NOT divide by zero or render "Infinity%" in the dashboard —
      // the existing `prev === 0 ? null` branch handles it.
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);
      mockAnalyticsEventCount.mockResolvedValue(0); // no visits
      mockConversationCount.mockResolvedValue(40); // but real engagement
      mockLeadCount.mockResolvedValue(0);

      const result = await service.getDeltas(TENANT_ID, NOW);

      const engaged = result.funnel.stages.find((s) => s.name === 'engaged')!;
      expect(engaged.count).toBe(40);
      expect(engaged.conversionFromPrevious).toBeNull();
    });

    it('filters converted stage by webhookStatus and windowed attempt time', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);
      mockConversationCount.mockResolvedValue(0);
      mockLeadCount.mockResolvedValue(0);

      await service.getDeltas(TENANT_ID, NOW);

      const sevenDaysAgo = new Date(NOW.getTime() - 7 * 24 * 60 * 60 * 1000);

      // Two lead.count calls: one for captured (createdAt filter), one for
      // converted (webhookStatus=delivered + webhookLastAttemptAt filter).
      expect(mockLeadCount).toHaveBeenCalledTimes(2);
      const convertedCall = mockLeadCount.mock.calls[1]![0];
      expect(convertedCall.where.webhookStatus).toBe('delivered');
      expect((convertedCall.where.webhookLastAttemptAt.gte as Date).getTime()).toBe(
        sevenDaysAgo.getTime(),
      );
    });

    // ─── deflection rate ───────────────────────────────────────────────
    //
    // Deflection is computed by subtraction: `conversations.findMany` returns
    // every conversation in the window, `handoffConvs.findMany` returns the
    // `metadata.needsHuman=true` subset, and deflected = total − handoff. The
    // Prisma filter on the handoff query is already asserted in the
    // "scopes all source queries" test above (`equals: true`), so here we
    // focus on the aggregation math rather than re-asserting the query shape.

    it('returns rate=null and deltaPercent=null for a tenant with zero conversations', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.deflection).toEqual({
        rate: null,
        deltaPercent: null,
        totalConversations: 0,
        deflectedConversations: 0,
      });
    });

    it('rate=0 when every conversation in the window triggered a handoff', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      // Every conversation is also in the handoff subset.
      const allConvs = [
        { startedAt: d('2026-04-22T09:00:00Z') },
        { startedAt: d('2026-04-21T09:00:00Z') },
        { startedAt: d('2026-04-20T09:00:00Z') },
      ];
      mockConversationFindMany
        .mockResolvedValueOnce(allConvs) // all
        .mockResolvedValueOnce(allConvs) // handoffs (same rows)
        .mockResolvedValueOnce([]); // closed-durations
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.deflection.totalConversations).toBe(3);
      expect(result.deflection.deflectedConversations).toBe(0);
      expect(result.deflection.rate).toBe(0);
      // Today had 1 conv (all handed off, rate=0), yesterday had 1 conv (same).
      // Delta = 0 − 0 = 0 pts.
      expect(result.deflection.deltaPercent).toBe(0);
    });

    it('rate=1 when no conversation in the window triggered a handoff', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany
        .mockResolvedValueOnce([
          { startedAt: d('2026-04-22T09:00:00Z') },
          { startedAt: d('2026-04-21T09:00:00Z') },
          { startedAt: d('2026-04-20T09:00:00Z') },
        ])
        .mockResolvedValueOnce([]) // no handoffs
        .mockResolvedValueOnce([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.deflection.totalConversations).toBe(3);
      expect(result.deflection.deflectedConversations).toBe(3);
      expect(result.deflection.rate).toBe(1);
      expect(result.deflection.deltaPercent).toBe(0);
    });

    it('counts conversations with needsHuman absent/false as deflected (subtraction semantics)', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      // `conversations.findMany` returns the whole window regardless of
      // metadata shape: {}, {needsHuman:false}, {needsHuman:true}, and
      // {other:'field'}. `handoffConvs.findMany` — via the Prisma
      // `equals: true` filter — only returns the single `needsHuman:true`
      // row. Subtraction must count all three non-handoff rows as deflected.
      mockConversationFindMany
        .mockResolvedValueOnce([
          { startedAt: d('2026-04-22T09:00:00Z') /* metadata: {} */ },
          { startedAt: d('2026-04-22T10:00:00Z') /* {needsHuman:false} */ },
          { startedAt: d('2026-04-22T11:00:00Z') /* {needsHuman:true} */ },
          { startedAt: d('2026-04-22T12:00:00Z') /* {other:'field'} */ },
        ])
        .mockResolvedValueOnce([
          // Only the {needsHuman:true} row matches the handoff filter.
          { startedAt: d('2026-04-22T11:00:00Z') },
        ])
        .mockResolvedValueOnce([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.deflection.totalConversations).toBe(4);
      expect(result.deflection.deflectedConversations).toBe(3);
      expect(result.deflection.rate).toBeCloseTo(0.75, 5);
    });

    it('computes deltaPercent as a percentage-point delta (not percent-change)', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      // Today: 5 convs, 1 handed off → rate 80%.
      // Yesterday: 4 convs, 1 handed off → rate 75%.
      // Delta should be +5 pts (80 − 75), NOT +6 or +7 ("percent-change").
      mockConversationFindMany
        .mockResolvedValueOnce([
          { startedAt: d('2026-04-22T01:00:00Z') },
          { startedAt: d('2026-04-22T02:00:00Z') },
          { startedAt: d('2026-04-22T03:00:00Z') },
          { startedAt: d('2026-04-22T04:00:00Z') },
          { startedAt: d('2026-04-22T05:00:00Z') },
          { startedAt: d('2026-04-21T01:00:00Z') },
          { startedAt: d('2026-04-21T02:00:00Z') },
          { startedAt: d('2026-04-21T03:00:00Z') },
          { startedAt: d('2026-04-21T04:00:00Z') },
        ])
        .mockResolvedValueOnce([
          { startedAt: d('2026-04-22T01:00:00Z') }, // 1 of 5 today
          { startedAt: d('2026-04-21T01:00:00Z') }, // 1 of 4 yesterday
        ])
        .mockResolvedValueOnce([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      expect(result.deflection.deltaPercent).toBe(5);
    });

    it('returns deltaPercent=null when yesterday had zero conversations', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany
        .mockResolvedValueOnce([
          { startedAt: d('2026-04-22T09:00:00Z') },
          { startedAt: d('2026-04-22T10:00:00Z') },
        ])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      // Window rate is well-defined (2/2 = 1), but day-over-day isn't —
      // yesterday is an undefined rate, so the delta must be null.
      expect(result.deflection.rate).toBe(1);
      expect(result.deflection.deltaPercent).toBeNull();
    });

    it('buckets deflection days by the tenant BotSchedule timezone (Asia/Kolkata)', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'Asia/Kolkata' });
      // NOW = 2026-04-22T15:00Z = 2026-04-22T20:30 IST. A UTC-midnight
      // conversation falls into today-IST but yesterday-UTC. The buckets
      // must follow IST; otherwise the day-over-day delta is wrong.
      mockConversationFindMany
        .mockResolvedValueOnce([
          // 2026-04-21T20:00Z = 2026-04-22T01:30 IST → TODAY (IST).
          { startedAt: d('2026-04-21T20:00:00Z') },
          // 2026-04-20T20:00Z = 2026-04-21T01:30 IST → YESTERDAY (IST).
          { startedAt: d('2026-04-20T20:00:00Z') },
        ])
        .mockResolvedValueOnce([
          // The today-IST conversation was handed off; yesterday-IST was not.
          { startedAt: d('2026-04-21T20:00:00Z') },
        ])
        .mockResolvedValueOnce([]);
      mockLeadFindMany.mockResolvedValue([]);

      const result = await service.getDeltas(TENANT_ID, NOW);

      // Today: 1 conv, 1 handoff → rate 0%. Yesterday: 1 conv, 0 handoff → rate 100%.
      // Delta = 0 − 100 = −100 pts. If we were bucketing in UTC, today would
      // count zero conversations and the delta would be null — so this asserts
      // the tz wiring.
      expect(result.deflection.deltaPercent).toBe(-100);
    });

    it('scopes deflection aggregation to the caller tenant (no cross-tenant leak)', async () => {
      mockBotScheduleFindUnique.mockResolvedValue({ timezone: 'UTC' });
      mockConversationFindMany.mockResolvedValue([]);
      mockLeadFindMany.mockResolvedValue([]);

      await service.getDeltas(TENANT_ID, NOW);

      // Both the all-conversations query and the handoff query must carry
      // tenantId. The handoff query additionally carries the needsHuman
      // metadata filter — already asserted in "scopes all source queries".
      const allCall = mockConversationFindMany.mock.calls[0]![0];
      const handoffCall = mockConversationFindMany.mock.calls[1]![0];
      expect(allCall.where.tenantId).toBe(TENANT_ID);
      expect(handoffCall.where.tenantId).toBe(TENANT_ID);
    });
  });
});
