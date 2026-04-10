import type { Job } from 'bullmq';
import pino from 'pino';

import { generateId } from '@chatforge/core';
import { getDatabase } from '../../config/database.js';
import { getQueue, createWorker, defaultJobOptions, QUEUE_NAMES } from '../../lib/queue/index.js';

const logger = pino({ name: 'analytics-worker' });

export interface AnalyticsAggregationJobData {
  tenantId: string;
  date: string; // ISO date string YYYY-MM-DD
}

async function processAnalyticsAggregation(
  job: Job<AnalyticsAggregationJobData>,
): Promise<void> {
  const { tenantId } = job.data;
  const dateStr = job.data.date || new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  logger.info({ tenantId, date: dateStr, jobId: job.id }, 'Starting analytics aggregation');

  const db = getDatabase();

  const dayStart = new Date(dateStr + 'T00:00:00.000Z');
  const dayEnd = new Date(dateStr + 'T23:59:59.999Z');

  // Fetch all conversations for the day
  const conversations = await db.conversation.findMany({
    where: {
      tenantId,
      startedAt: { gte: dayStart, lte: dayEnd },
    },
    include: {
      messages: {
        select: { role: true, content: true, createdAt: true, metadata: true },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  const totalChats = conversations.length;

  // Unique visitors
  const visitorIds = new Set(conversations.map((c) => c.visitorId));
  const uniqueVisitors = visitorIds.size;

  // Avg messages per chat
  const totalMessages = conversations.reduce((sum, c) => sum + c.messages.length, 0);
  const avgMessagesPerChat = totalChats > 0 ? totalMessages / totalChats : 0;

  // Avg response time (time between user message and next assistant message)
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
  const avgResponseTimeMs = responseCount > 0 ? totalResponseTimeMs / responseCount : 0;

  // Top questions (extract keywords from user messages)
  const wordCounts = new Map<string, number>();
  const stopWords = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'were', 'do', 'does', 'did',
    'have', 'has', 'had', 'be', 'been', 'being', 'i', 'me', 'my', 'you',
    'your', 'we', 'our', 'it', 'its', 'this', 'that', 'what', 'which',
    'who', 'how', 'can', 'will', 'would', 'could', 'should', 'to', 'of',
    'in', 'for', 'on', 'with', 'at', 'by', 'from', 'and', 'or', 'not',
    'no', 'but', 'if', 'so', 'as', 'about',
  ]);

  const userMessages: string[] = [];
  for (const conv of conversations) {
    for (const msg of conv.messages) {
      if (msg.role === 'user') {
        userMessages.push(msg.content);
        const words = msg.content.toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/);
        for (const word of words) {
          if (word.length > 2 && !stopWords.has(word)) {
            wordCounts.set(word, (wordCounts.get(word) ?? 0) + 1);
          }
        }
      }
    }
  }

  const topQuestions = Array.from(wordCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([question, count]) => ({ question, count }));

  // Product mentions (products referenced in assistant metadata)
  const productMentionCounts = new Map<string, number>();
  for (const conv of conversations) {
    for (const msg of conv.messages) {
      if (msg.role === 'assistant') {
        const metadata = msg.metadata as Record<string, unknown>;
        const recommendations = metadata?.['productRecommendations'] as string[] | undefined;
        if (recommendations) {
          for (const productId of recommendations) {
            productMentionCounts.set(productId, (productMentionCounts.get(productId) ?? 0) + 1);
          }
        }
      }
    }
  }

  const productMentions = Array.from(productMentionCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([product, count]) => ({ product, count }));

  // Resolution rate (chats that did NOT result in human handoff)
  let handoffCount = 0;
  for (const conv of conversations) {
    const metadata = conv.metadata as Record<string, unknown>;
    if (metadata?.['needsHuman'] === true) {
      handoffCount++;
    }
  }
  const resolutionRate = totalChats > 0 ? (totalChats - handoffCount) / totalChats : 0;

  // Peak hours
  const hourCounts = new Array(24).fill(0) as number[];
  for (const conv of conversations) {
    hourCounts[conv.startedAt.getUTCHours()]!++;
  }
  const peakHours = hourCounts.map((count, hour) => ({ hour, count }));

  // Count leads captured that day
  const totalLeads = await db.lead.count({
    where: {
      tenantId,
      createdAt: { gte: dayStart, lte: dayEnd },
    },
  });

  // Upsert analytics daily record
  await db.analyticsDaily.upsert({
    where: {
      tenantId_date: { tenantId, date: dayStart },
    },
    create: {
      id: generateId(),
      tenantId,
      date: dayStart,
      totalChats,
      uniqueVisitors,
      avgMessagesPerChat: Math.round(avgMessagesPerChat * 100) / 100,
      avgResponseTimeMs: Math.round(avgResponseTimeMs),
      topQuestions,
      productMentions,
      resolutionRate: Math.round(resolutionRate * 1000) / 1000,
      peakHours,
      totalLeads,
      handoffCount,
    },
    update: {
      totalChats,
      uniqueVisitors,
      avgMessagesPerChat: Math.round(avgMessagesPerChat * 100) / 100,
      avgResponseTimeMs: Math.round(avgResponseTimeMs),
      topQuestions,
      productMentions,
      resolutionRate: Math.round(resolutionRate * 1000) / 1000,
      peakHours,
      totalLeads,
      handoffCount,
    },
  });

  logger.info(
    { tenantId, date: dateStr, totalChats, uniqueVisitors, resolutionRate },
    'Analytics aggregation completed',
  );
}

export function startAnalyticsWorker(): ReturnType<typeof createWorker<AnalyticsAggregationJobData>> {
  const worker = createWorker<AnalyticsAggregationJobData>(
    QUEUE_NAMES.ANALYTICS_AGGREGATION,
    processAnalyticsAggregation,
    2,
  );

  worker.on('completed', (job) => {
    logger.info({ jobId: job.id }, 'Analytics aggregation job completed');
  });

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, error: err.message }, 'Analytics aggregation job failed');
  });

  return worker;
}

export async function scheduleAnalyticsAggregation(): Promise<void> {
  const db = getDatabase();
  const queue = getQueue(QUEUE_NAMES.ANALYTICS_AGGREGATION);

  const tenants = await db.tenant.findMany({
    select: { id: true },
  });

  for (const tenant of tenants) {
    const jobId = `analytics-agg-${tenant.id}`;

    // Schedule daily at midnight UTC
    await queue.upsertJobScheduler(
      jobId,
      { pattern: '5 0 * * *' }, // 00:05 UTC daily (5 min after midnight to ensure day data is complete)
      {
        name: 'analytics-aggregation',
        data: {
          tenantId: tenant.id,
          date: '', // Will be set to yesterday's date at runtime
        },
        opts: defaultJobOptions(),
      },
    );

    logger.info({ tenantId: tenant.id, jobId }, 'Scheduled daily analytics aggregation');
  }
}

export async function triggerAnalyticsAggregation(
  tenantId: string,
  date: string,
): Promise<string> {
  const queue = getQueue(QUEUE_NAMES.ANALYTICS_AGGREGATION);

  const job = await queue.add(
    'analytics-aggregation-manual',
    { tenantId, date },
    { ...defaultJobOptions(), jobId: `manual-analytics-${tenantId}-${date}` },
  );

  return job.id ?? '';
}
