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
  leadsToday: number;
  leadsYesterday: number;
  handoffsActive: number;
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
    const handoffStaleCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [
      totalChatsToday,
      totalChatsYesterday,
      activeVisitors,
      totalDocuments,
      totalConversations,
      todaysMessages,
      leadsToday,
      leadsYesterday,
      handoffsActive,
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
          createdAt: { gte: todayStart },
        },
        select: { conversationId: true, role: true, createdAt: true },
        orderBy: [{ conversationId: 'asc' }, { createdAt: 'asc' }],
        take: 1000,
      }),
      db.lead.count({
        where: { tenantId, createdAt: { gte: todayStart } },
      }),
      db.lead.count({
        where: {
          tenantId,
          createdAt: { gte: yesterdayStart, lt: todayStart },
        },
      }),
      db.conversation.count({
        where: {
          tenantId,
          endedAt: null,
          startedAt: { gte: handoffStaleCutoff },
          metadata: { path: ['needsHuman'], equals: true },
        },
      }),
    ]);

    const deltas: number[] = [];
    for (let i = 1; i < todaysMessages.length; i += 1) {
      const curr = todaysMessages[i]!;
      const prev = todaysMessages[i - 1]!;
      if (
        curr.role === 'assistant' &&
        prev.role === 'user' &&
        curr.conversationId === prev.conversationId
      ) {
        deltas.push(curr.createdAt.getTime() - prev.createdAt.getTime());
      }
    }
    const avgResponseTimeMs = deltas.length
      ? Math.round(deltas.reduce((sum, d) => sum + d, 0) / deltas.length)
      : 0;

    return {
      totalChatsToday,
      totalChatsYesterday,
      avgResponseTimeMs,
      activeVisitors,
      totalDocuments,
      totalConversations,
      leadsToday,
      leadsYesterday,
      handoffsActive,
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
    const recent = await db.analyticsDaily.findMany({
      where: { tenantId },
      orderBy: { date: 'desc' },
      take: 7,
      select: { topQuestions: true },
    });

    // Merge keyword counts from last 7 days
    const merged = new Map<string, number>();
    for (const day of recent) {
      const questions = day.topQuestions as Array<{ question: string; count: number }>;
      for (const q of questions) {
        merged.set(q.question, (merged.get(q.question) ?? 0) + q.count);
      }
    }

    return Array.from(merged.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([word, count]) => ({ word, count }));
  }

  async getBusiestHours(tenantId: string, days: number = 30) {
    const db = getDatabase();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const conversations = await db.conversation.findMany({
      where: {
        tenantId,
        startedAt: { gte: startDate },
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
