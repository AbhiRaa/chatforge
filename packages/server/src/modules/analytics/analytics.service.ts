import { generateId } from '@chatforge/core';
import type { Prisma } from '@prisma/client';

import { getDatabase } from '../../config/database.js';
import type { TrackEventInput, GetAnalyticsInput } from './analytics.schema.js';

export interface DashboardMetrics {
  totalChatsToday: number;
  totalChatsYesterday: number;
  avgResponseTimeMs: number;
  activeVisitors: number;
  totalDocuments: number;
  totalConversations: number;
}

export interface ChartDataPoint {
  date: string;
  count: number;
}

export interface AnalyticsQueryResult {
  events: Array<{
    id: string;
    eventType: string;
    payload: unknown;
    createdAt: Date;
  }>;
  total: number;
}

export class AnalyticsService {
  async track(tenantId: string, input: TrackEventInput) {
    const db = getDatabase();

    return db.analyticsEvent.create({
      data: {
        id: generateId(),
        tenantId,
        eventType: input.eventType,
        payload: input.payload as Prisma.InputJsonValue,
      },
    });
  }

  async query(tenantId: string, input: GetAnalyticsInput): Promise<AnalyticsQueryResult> {
    const db = getDatabase();

    const where = {
      tenantId,
      createdAt: {
        gte: input.startDate,
        lte: input.endDate,
      },
      ...(input.eventType ? { eventType: input.eventType } : {}),
    };

    const [events, total] = await Promise.all([
      db.analyticsEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      db.analyticsEvent.count({ where }),
    ]);

    return { events, total };
  }

  async getDashboardMetrics(tenantId: string): Promise<DashboardMetrics> {
    const db = getDatabase();

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterdayStart = new Date(todayStart);
    yesterdayStart.setDate(yesterdayStart.getDate() - 1);

    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    const [
      totalChatsToday,
      totalChatsYesterday,
      activeVisitors,
      totalDocuments,
      totalConversations,
      recentMessages,
    ] = await Promise.all([
      db.conversation.count({
        where: { tenantId, startedAt: { gte: todayStart } },
      }),
      db.conversation.count({
        where: {
          tenantId,
          startedAt: { gte: yesterdayStart, lt: todayStart },
        },
      }),
      db.conversation.groupBy({
        by: ['visitorId'],
        where: { tenantId, startedAt: { gte: oneHourAgo } },
      }).then((groups: unknown[]) => groups.length),
      db.knowledgeDocument.count({ where: { tenantId } }),
      db.conversation.count({ where: { tenantId } }),
      db.chatMessage.findMany({
        where: {
          conversation: { tenantId },
          role: 'assistant',
          createdAt: { gte: todayStart },
        },
        select: { createdAt: true, conversation: { select: { startedAt: true } } },
        take: 100,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    let avgResponseTimeMs = 0;
    if (recentMessages.length > 0) {
      const totalMs = recentMessages.reduce((sum: number, msg: typeof recentMessages[number]) => {
        return sum + (msg.createdAt.getTime() - msg.conversation.startedAt.getTime());
      }, 0);
      avgResponseTimeMs = Math.round(totalMs / recentMessages.length);
    }

    return {
      totalChatsToday,
      totalChatsYesterday,
      avgResponseTimeMs,
      activeVisitors,
      totalDocuments,
      totalConversations,
    };
  }

  async getChatsOverTime(tenantId: string, days: number = 30): Promise<ChartDataPoint[]> {
    const db = getDatabase();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const conversations = await db.conversation.findMany({
      where: {
        tenantId,
        startedAt: { gte: startDate },
      },
      select: { startedAt: true },
      orderBy: { startedAt: 'asc' },
    });

    const countsByDate = new Map<string, number>();
    for (let i = 0; i <= days; i++) {
      const d = new Date(startDate);
      d.setDate(d.getDate() + i);
      countsByDate.set(d.toISOString().split('T')[0]!, 0);
    }

    for (const conv of conversations) {
      const dateKey = conv.startedAt.toISOString().split('T')[0]!;
      countsByDate.set(dateKey, (countsByDate.get(dateKey) ?? 0) + 1);
    }

    return Array.from(countsByDate.entries()).map(([date, count]) => ({ date, count }));
  }

  async getPopularQuestions(tenantId: string, limit: number = 20) {
    const db = getDatabase();

    const messages = await db.chatMessage.findMany({
      where: {
        conversation: { tenantId },
        role: 'user',
      },
      select: { content: true },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });

    const wordCounts = new Map<string, number>();
    const stopWords = new Set(['the', 'a', 'an', 'is', 'are', 'was', 'were', 'do', 'does', 'did', 'have', 'has', 'had', 'be', 'been', 'being', 'i', 'me', 'my', 'you', 'your', 'we', 'our', 'it', 'its', 'this', 'that', 'what', 'which', 'who', 'how', 'can', 'will', 'would', 'could', 'should', 'to', 'of', 'in', 'for', 'on', 'with', 'at', 'by', 'from', 'and', 'or', 'not', 'no', 'but', 'if', 'so', 'as', 'about']);

    for (const msg of messages) {
      const words = msg.content.toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/);
      for (const word of words) {
        if (word.length > 2 && !stopWords.has(word)) {
          wordCounts.set(word, (wordCounts.get(word) ?? 0) + 1);
        }
      }
    }

    return Array.from(wordCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([word, count]) => ({ word, count }));
  }

  async getBusiestHours(tenantId: string) {
    const db = getDatabase();
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const conversations = await db.conversation.findMany({
      where: {
        tenantId,
        startedAt: { gte: thirtyDaysAgo },
      },
      select: { startedAt: true },
    });

    const hourCounts = new Array(24).fill(0) as number[];
    for (const conv of conversations) {
      hourCounts[conv.startedAt.getHours()]!++;
    }

    return hourCounts.map((count, hour) => ({ hour, count }));
  }

  async getDailyAggregates(tenantId: string, days: number = 30) {
    const db = getDatabase();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    return db.analyticsDaily.findMany({
      where: {
        tenantId,
        date: { gte: startDate },
      },
      orderBy: { date: 'asc' },
    });
  }
}
