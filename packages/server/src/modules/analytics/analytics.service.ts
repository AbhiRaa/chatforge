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

export interface DeltaWindow {
  today: number;
  yesterday: number;
  /**
   * Integer percentage change from yesterday to today. `null` when the
   * yesterday baseline was zero but today is non-zero (technically infinite —
   * the dashboard renders this as a "new" badge rather than "+∞%").
   */
  deltaPercent: number | null;
  /** Oldest-first seven-day count array ending with today. */
  sparkline: number[];
}

export interface SessionDurationStats {
  /** Arithmetic mean of durationSec over closed conversations in the window. 0 when no closed conversations. */
  avgSessionSec: number;
  /** Median of durationSec (more robust to handoff outliers). 0 when no closed conversations. */
  medianSessionSec: number;
  /** Count of closed conversations the stats are computed over. */
  count: number;
}

export interface FunnelStage {
  /** Stable identifier, used by the dashboard for keys. */
  name: 'visited' | 'engaged' | 'captured' | 'converted';
  /** Display copy. */
  label: string;
  count: number;
  /**
   * Count divided by the previous stage's count (0–1). `null` for the first
   * stage or when the previous stage count was 0 (undefined conversion).
   */
  conversionFromPrevious: number | null;
}

export interface FunnelStats {
  stages: FunnelStage[];
}

export interface FeedbackStats {
  /** Count of rating=+1 rows created in the window. */
  positive: number;
  /** Count of rating=-1 rows created in the window. */
  negative: number;
  /** positive + negative. */
  total: number;
  /**
   * positive / total as a 0–1 fraction. `null` when total is 0 (no
   * feedback yet) so the dashboard can render an empty state rather
   * than a misleading 0%.
   */
  positiveRate: number | null;
}

export interface DeflectionStats {
  /**
   * Fraction of conversations in the window the bot resolved without handoff
   * (0–1). `null` when the window has no conversations — the dashboard renders
   * an em-dash rather than a misleading 0%.
   *
   * "Deflected" = conversation without `metadata.needsHuman = true`. Higher
   * rate ⇒ bot handled more questions independently.
   */
  rate: number | null;
  /**
   * Percentage-point change between today's rate and yesterday's rate, rounded
   * to an integer (e.g., 80% today vs 75% yesterday → `+5`). `null` when
   * either day had zero conversations (no rate to compare).
   *
   * This is a *percentage-point* delta, not a percent-change — the tile reads
   * "deflection went up 5 points," not "deflection went up 6.7%."
   */
  deltaPercent: number | null;
  /** Total conversations in the window (denominator). */
  totalConversations: number;
  /** Conversations without `needsHuman` in the window (numerator). */
  deflectedConversations: number;
}

export interface AnalyticsDeltas {
  timezone: string;
  conversations: DeltaWindow;
  leads: DeltaWindow;
  handoffs: DeltaWindow;
  sessionDuration: SessionDurationStats;
  feedback: FeedbackStats;
  funnel: FunnelStats;
  deflection: DeflectionStats;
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

  /**
   * Leads captured per day over the given window. Buckets on
   * `Lead.createdAt`. Same shape as getChatsOverTime so the dashboard's
   * chart can swap series without touching scales or interpolation.
   */
  async getLeadsOverTime(tenantId: string, days: number = 30): Promise<ChartDataPoint[]> {
    const db = getDatabase();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const leads = await db.lead.findMany({
      where: {
        tenantId,
        createdAt: { gte: startDate },
      },
      select: { createdAt: true },
      orderBy: { createdAt: 'asc' },
    });

    const countsByDate = new Map<string, number>();
    for (let i = 0; i <= days; i++) {
      const d = new Date(startDate);
      d.setDate(d.getDate() + i);
      countsByDate.set(d.toISOString().split('T')[0]!, 0);
    }

    for (const lead of leads) {
      const dateKey = lead.createdAt.toISOString().split('T')[0]!;
      countsByDate.set(dateKey, (countsByDate.get(dateKey) ?? 0) + 1);
    }

    return Array.from(countsByDate.entries()).map(([date, count]) => ({ date, count }));
  }

  /**
   * Handoffs triggered per day over the given window. A conversation
   * counts on the day it was started if its metadata.needsHuman flag
   * is set (the flag is additive and persistent once the bot asks for
   * a human). Same shape as getChatsOverTime.
   */
  async getHandoffsOverTime(tenantId: string, days: number = 30): Promise<ChartDataPoint[]> {
    const db = getDatabase();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const conversations = await db.conversation.findMany({
      where: {
        tenantId,
        startedAt: { gte: startDate },
        metadata: { path: ['needsHuman'], equals: true },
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
      .map(([question, count]) => ({ question, count }));
  }

  /**
   * Histogram of conversations by hour-of-day (0–23), bucketed in the
   * tenant's configured `BotSchedule.timezone` (UTC fallback).
   *
   * The dashboard label reads "Busiest hours · local" — "local" means the
   * tenant's local time, not the Node process's time. Previously used
   * `startedAt.getHours()` which would shift buckets by the server's
   * offset (e.g., an IST tenant running against a UTC server saw every
   * conversation shifted back 5.5 hours).
   */
  async getBusiestHours(tenantId: string, days: number = 30) {
    const db = getDatabase();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const [schedule, conversations] = await Promise.all([
      db.botSchedule.findUnique({
        where: { tenantId },
        select: { timezone: true },
      }),
      db.conversation.findMany({
        where: {
          tenantId,
          startedAt: { gte: startDate },
        },
        select: { startedAt: true },
      }),
    ]);

    const tz = schedule?.timezone ?? 'UTC';
    const hourFormatter = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone: tz,
    });

    const hourCounts = new Array(24).fill(0) as number[];
    for (const conv of conversations) {
      // `en-US` + `hour: 'numeric'` + `hour12: false` emits "0"…"23" for
      // most timezones, but at midnight it emits "24" instead of "0".
      // Normalize modulo 24 so the bucket index stays in [0, 23].
      const raw = Number.parseInt(hourFormatter.format(conv.startedAt), 10);
      const hour = Number.isFinite(raw) ? raw % 24 : 0;
      hourCounts[hour]!++;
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

  /**
   * Today / yesterday / 7-day sparkline counts for the three KPIs that the
   * AnalyticsPage surfaces (conversations, leads, handoffs).
   *
   * "Today" is resolved in the tenant's configured BotSchedule.timezone (UTC
   * fallback) so a 09:00-to-18:00 Asia/Kolkata tenant sees their local
   * calendar day rather than a UTC boundary that cuts their business day in
   * half. AnalyticsDaily is not used here because its rows are keyed by UTC
   * date and the "today" row doesn't exist until the daily worker runs at
   * 00:05 UTC — so we aggregate from raw Conversation and Lead tables,
   * which are both indexed by (tenantId, startedAt/createdAt) and cheap over
   * a 7-day window.
   */
  async getDeltas(
    tenantId: string,
    now: Date = new Date(),
    windowDays: number = 7,
  ): Promise<AnalyticsDeltas> {
    const db = getDatabase();

    // `windowDays` sets how far back we fetch for sample-based stats
    // (sessionDuration, feedback, funnel). The today/yesterday bucketing
    // inside buildDeltaWindow is always calendar-day in tenant tz and
    // independent of this window.
    const windowStart = new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000);

    const [
      schedule,
      conversations,
      leads,
      handoffConvs,
      closedDurations,
      feedbackPositive,
      feedbackNegative,
      funnel,
    ] = await Promise.all([
      db.botSchedule.findUnique({
        where: { tenantId },
        select: { timezone: true },
      }),
      db.conversation.findMany({
        where: {
          tenantId,
          startedAt: { gte: windowStart },
        },
        select: { startedAt: true },
      }),
      db.lead.findMany({
        where: {
          tenantId,
          createdAt: { gte: windowStart },
        },
        select: { createdAt: true },
      }),
      db.conversation.findMany({
        where: {
          tenantId,
          startedAt: { gte: windowStart },
          metadata: { path: ['needsHuman'], equals: true },
        },
        select: { startedAt: true },
      }),
      // Windowed by `endedAt` so a conversation started earlier but closed
      // inside the window still contributes — "sessions that ended in the
      // last 7 days" is what the dashboard tile represents.
      db.conversation.findMany({
        where: {
          tenantId,
          endedAt: { gte: windowStart, not: null },
          durationSec: { not: null },
        },
        select: { durationSec: true },
      }),
      db.messageFeedback.count({
        where: { tenantId, rating: 1, createdAt: { gte: windowStart } },
      }),
      db.messageFeedback.count({
        where: { tenantId, rating: -1, createdAt: { gte: windowStart } },
      }),
      computeFunnelStats(tenantId, windowStart),
    ]);

    const tz = schedule?.timezone ?? 'UTC';

    return {
      timezone: tz,
      conversations: buildDeltaWindow(
        conversations.map((c) => c.startedAt),
        tz,
        now,
      ),
      leads: buildDeltaWindow(
        leads.map((l) => l.createdAt),
        tz,
        now,
      ),
      handoffs: buildDeltaWindow(
        handoffConvs.map((c) => c.startedAt),
        tz,
        now,
      ),
      sessionDuration: computeSessionDurationStats(
        closedDurations
          .map((c) => c.durationSec)
          .filter((d): d is number => d !== null),
      ),
      feedback: computeFeedbackStats(feedbackPositive, feedbackNegative),
      funnel,
      deflection: computeDeflectionStats(
        conversations.map((c) => c.startedAt),
        handoffConvs.map((c) => c.startedAt),
        tz,
        now,
      ),
    };
  }
}

function computeFeedbackStats(
  positive: number,
  negative: number,
): FeedbackStats {
  const total = positive + negative;
  const positiveRate = total === 0 ? null : positive / total;
  return { positive, negative, total, positiveRate };
}

/**
 * Builds the 4-stage conversion funnel from existing data — no new
 * instrumentation beyond the widget visit beacon.
 *
 *   Stage 1 · visited   = widget-visit AnalyticsEvents in the window
 *   Stage 2 · engaged   = conversations with >=1 user message in the window
 *   Stage 3 · captured  = Leads created in the window
 *   Stage 4 · converted = Leads where webhookStatus='delivered' and the
 *                         last attempt landed in the window
 *
 * `conversionFromPrevious` is count[i] / count[i-1] as a 0-1 fraction. The
 * dashboard renders this as a percentage; null for the first stage and for
 * any stage where the previous count is zero.
 *
 * Pre-deploy state: tenants with no visit beacons yet see visited=0. The
 * existing `prev === 0 ? null` branch handles the cascade — Engaged's
 * conversion is rendered as `—` rather than a divide-by-zero, and
 * downstream stages compute normally off their own (non-zero) predecessor.
 */
export async function computeFunnelStats(
  tenantId: string,
  windowStart: Date,
): Promise<FunnelStats> {
  const db = getDatabase();

  const [visited, engaged, captured, converted] = await Promise.all([
    db.analyticsEvent.count({
      where: {
        tenantId,
        eventType: 'widget-visit',
        createdAt: { gte: windowStart },
      },
    }),
    db.conversation.count({
      where: {
        tenantId,
        startedAt: { gte: windowStart },
        messages: { some: { role: 'user' } },
      },
    }),
    db.lead.count({
      where: { tenantId, createdAt: { gte: windowStart } },
    }),
    db.lead.count({
      where: {
        tenantId,
        webhookStatus: 'delivered',
        webhookLastAttemptAt: { gte: windowStart, not: null },
      },
    }),
  ]);

  const counts = [visited, engaged, captured, converted] as const;
  const labels = ['Visited', 'Engaged', 'Lead captured', 'Converted'] as const;
  const names: FunnelStage['name'][] = ['visited', 'engaged', 'captured', 'converted'];

  const stages: FunnelStage[] = counts.map((count, i) => {
    let conv: number | null;
    if (i === 0) {
      conv = null;
    } else {
      const prev = counts[i - 1]!;
      conv = prev === 0 ? null : count / prev;
    }
    return {
      name: names[i]!,
      label: labels[i]!,
      count,
      conversionFromPrevious: conv,
    };
  });

  return { stages };
}

/**
 * Compute deflection rate stats over the 7-day window plus a day-over-day
 * percentage-point delta.
 *
 * We derive "deflected" by subtraction (total − handoff) rather than a Prisma
 * `NOT: { metadata: { path: ['needsHuman'], equals: true } }` filter. Postgres
 * three-valued logic: if the `needsHuman` key is absent, `metadata -> 'needsHuman'`
 * is NULL, `NULL = true` is NULL, `NOT NULL` is NULL — which Postgres treats
 * as not-matching. That would wrongly exclude conversations with no flag set,
 * i.e. the deflected ones we want to count. Subtraction sidesteps the whole
 * issue and costs zero extra queries (both inputs are already fetched).
 *
 * The `needsHuman` flag is set-only: once written to `true` by the handoff
 * paths in `chat.service.ts`, there is no code that unsets or flips it to
 * `false`. So "conversations with `needsHuman === true`" is a monotonic
 * subset of all conversations in a window — no reset-handling required.
 */
function computeDeflectionStats(
  allStartedAt: Date[],
  handoffStartedAt: Date[],
  tz: string,
  now: Date,
): DeflectionStats {
  const totalWindow = allStartedAt.length;
  const handoffWindow = handoffStartedAt.length;
  const deflectedWindow = totalWindow - handoffWindow;
  const rate = totalWindow === 0 ? null : deflectedWindow / totalWindow;

  const dayFormatter = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: tz,
  });

  const totalByDay = new Map<string, number>();
  for (const ts of allStartedAt) {
    const key = dayFormatter.format(ts);
    totalByDay.set(key, (totalByDay.get(key) ?? 0) + 1);
  }
  const handoffByDay = new Map<string, number>();
  for (const ts of handoffStartedAt) {
    const key = dayFormatter.format(ts);
    handoffByDay.set(key, (handoffByDay.get(key) ?? 0) + 1);
  }

  const DAY_MS = 24 * 60 * 60 * 1000;
  const todayKey = dayFormatter.format(now);
  const yesterdayKey = dayFormatter.format(new Date(now.getTime() - DAY_MS));

  const totalToday = totalByDay.get(todayKey) ?? 0;
  const totalYesterday = totalByDay.get(yesterdayKey) ?? 0;
  const handoffToday = handoffByDay.get(todayKey) ?? 0;
  const handoffYesterday = handoffByDay.get(yesterdayKey) ?? 0;

  const rateToday = totalToday === 0 ? null : (totalToday - handoffToday) / totalToday;
  const rateYesterday =
    totalYesterday === 0 ? null : (totalYesterday - handoffYesterday) / totalYesterday;

  const deltaPercent =
    rateToday === null || rateYesterday === null
      ? null
      : Math.round((rateToday - rateYesterday) * 100);

  return {
    rate,
    deltaPercent,
    totalConversations: totalWindow,
    deflectedConversations: deflectedWindow,
  };
}

function computeSessionDurationStats(durations: number[]): SessionDurationStats {
  if (durations.length === 0) {
    return { avgSessionSec: 0, medianSessionSec: 0, count: 0 };
  }
  const sum = durations.reduce((acc, d) => acc + d, 0);
  const avgSessionSec = Math.round(sum / durations.length);
  const sorted = [...durations].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const medianSessionSec =
    sorted.length % 2 === 0
      ? Math.round((sorted[mid - 1]! + sorted[mid]!) / 2)
      : sorted[mid]!;
  return { avgSessionSec, medianSessionSec, count: durations.length };
}

/**
 * Bucket timestamps into local-calendar-date counts using the tenant's
 * timezone and produce today/yesterday totals plus a 7-day sparkline (oldest
 * first, ending with today). Date arithmetic uses the `now - i * 86_400_000`
 * approximation, which is correct to a 1-hour edge only around DST
 * transitions — acceptable for a dashboard KPI strip.
 */
function buildDeltaWindow(
  timestamps: Date[],
  tz: string,
  now: Date,
): DeltaWindow {
  const dayFormatter = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: tz,
  });

  const counts = new Map<string, number>();
  for (const ts of timestamps) {
    const key = dayFormatter.format(ts);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const DAY_MS = 24 * 60 * 60 * 1000;
  const sparkline: number[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    const key = dayFormatter.format(new Date(now.getTime() - i * DAY_MS));
    sparkline.push(counts.get(key) ?? 0);
  }

  const today = sparkline[6] ?? 0;
  const yesterday = sparkline[5] ?? 0;

  let deltaPercent: number | null;
  if (yesterday === 0) {
    // Cannot compute a meaningful percentage against a zero baseline. If
    // both are zero, the period is flat (0%); if today is non-zero, the
    // delta is technically infinite — return null so the dashboard can
    // render "new" instead of "+∞%" or "+NaN%".
    deltaPercent = today === 0 ? 0 : null;
  } else {
    deltaPercent = Math.round(((today - yesterday) / yesterday) * 100);
  }

  return { today, yesterday, deltaPercent, sparkline };
}
