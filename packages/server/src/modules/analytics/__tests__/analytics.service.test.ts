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
      // Setup mock return values in the same order as Promise.all in the service
      mockConversationCount
        .mockResolvedValueOnce(15)   // totalChatsToday
        .mockResolvedValueOnce(10)   // totalChatsYesterday
        .mockResolvedValueOnce(100); // totalConversations (5th call)

      mockConversationGroupBy.mockResolvedValue([
        { visitorId: 'v1' },
        { visitorId: 'v2' },
        { visitorId: 'v3' },
      ]); // 3 active visitors

      mockKnowledgeDocumentCount.mockResolvedValue(50); // totalDocuments

      // Mock assistant messages for response time calculation
      const now = new Date();
      const conversationStart = new Date(now.getTime() - 5000); // 5s ago
      mockChatMessageFindMany.mockResolvedValue([
        {
          createdAt: new Date(conversationStart.getTime() + 2000), // 2s after conv start
          conversation: { startedAt: conversationStart },
        },
        {
          createdAt: new Date(conversationStart.getTime() + 4000), // 4s after conv start
          conversation: { startedAt: conversationStart },
        },
      ]);

      const metrics = await service.getDashboardMetrics(TENANT_ID);

      expect(metrics.totalChatsToday).toBe(15);
      expect(metrics.totalChatsYesterday).toBe(10);
      expect(metrics.activeVisitors).toBe(3);
      expect(metrics.totalDocuments).toBe(50);
      expect(metrics.totalConversations).toBe(100);
      expect(metrics.avgResponseTimeMs).toBe(3000); // (2000 + 4000) / 2
    });

    it('returns zero avg response time when no recent messages exist', async () => {
      mockConversationCount
        .mockResolvedValueOnce(0)  // totalChatsToday
        .mockResolvedValueOnce(0)  // totalChatsYesterday
        .mockResolvedValueOnce(0); // totalConversations

      mockConversationGroupBy.mockResolvedValue([]); // no active visitors
      mockKnowledgeDocumentCount.mockResolvedValue(0);
      mockChatMessageFindMany.mockResolvedValue([]); // no messages

      const metrics = await service.getDashboardMetrics(TENANT_ID);

      expect(metrics.totalChatsToday).toBe(0);
      expect(metrics.totalChatsYesterday).toBe(0);
      expect(metrics.avgResponseTimeMs).toBe(0);
      expect(metrics.activeVisitors).toBe(0);
      expect(metrics.totalDocuments).toBe(0);
      expect(metrics.totalConversations).toBe(0);
    });

    it('queries with correct time boundaries', async () => {
      mockConversationCount.mockResolvedValue(0);
      mockConversationGroupBy.mockResolvedValue([]);
      mockKnowledgeDocumentCount.mockResolvedValue(0);
      mockChatMessageFindMany.mockResolvedValue([]);

      await service.getDashboardMetrics(TENANT_ID);

      // totalChatsToday: conversation.count with startedAt >= todayStart
      expect(mockConversationCount).toHaveBeenCalledWith({
        where: {
          tenantId: TENANT_ID,
          startedAt: { gte: expect.any(Date) },
        },
      });

      // totalChatsYesterday: conversation.count with range
      expect(mockConversationCount).toHaveBeenCalledWith({
        where: {
          tenantId: TENANT_ID,
          startedAt: { gte: expect.any(Date), lt: expect.any(Date) },
        },
      });

      // activeVisitors: groupBy visitorId, last hour
      expect(mockConversationGroupBy).toHaveBeenCalledWith({
        by: ['visitorId'],
        where: {
          tenantId: TENANT_ID,
          startedAt: { gte: expect.any(Date) },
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
      expect(result[0]).toEqual({ word: 'stethoscope', count: 12 });
      expect(result[1]).toEqual({ word: 'gloves', count: 5 });
      expect(result[2]).toEqual({ word: 'masks', count: 4 });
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
      expect(result[0]!.word).toBe('a');
      expect(result[2]!.word).toBe('c');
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
      expect(result[0]).toEqual({ word: 'price', count: 9 });
    });
  });

  // ─── getBusiestHours ──────────────────────────────────────────────────

  describe('getBusiestHours', () => {
    it('counts conversations by hour of day', async () => {
      mockConversationFindMany.mockResolvedValue([
        { startedAt: new Date('2026-04-10T10:00:00') },
        { startedAt: new Date('2026-04-10T10:30:00') },
        { startedAt: new Date('2026-04-10T14:00:00') },
        { startedAt: new Date('2026-04-11T10:15:00') },
      ]);

      const result = await service.getBusiestHours(TENANT_ID);

      expect(result).toHaveLength(24);
      // Hour 10 should have 3 conversations
      expect(result[10]!.count).toBe(3);
      // Hour 14 should have 1 conversation
      expect(result[14]!.count).toBe(1);
      // Other hours should be 0
      expect(result[0]!.count).toBe(0);
      expect(result[23]!.count).toBe(0);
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
});
