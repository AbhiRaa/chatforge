import { generateId } from '@chatforge/core';
import { getRedis } from '../../config/redis.js';
import { getDatabase } from '../../config/database.js';

const REDIS_KEY_TTL_SECONDS = 48 * 60 * 60; // 48 hours

function todayKey(tenantId: string): string {
  const date = new Date().toISOString().slice(0, 10);
  return `usage:${tenantId}:${date}`;
}

export class UsageService {
  async trackMessage(tenantId: string, tokenCount: number): Promise<void> {
    const redis = getRedis();
    const key = todayKey(tenantId);

    await redis.hincrby(key, 'messages', 1);
    await redis.hincrby(key, 'tokens', tokenCount);
    await redis.expire(key, REDIS_KEY_TTL_SECONDS);
  }

  async getRealtimeUsage(tenantId: string): Promise<{ messages: number; tokens: number }> {
    const redis = getRedis();
    const key = todayKey(tenantId);
    const data = await redis.hgetall(key);

    return {
      messages: parseInt(data['messages'] ?? '0', 10),
      tokens: parseInt(data['tokens'] ?? '0', 10),
    };
  }

  async flushToDatabase(): Promise<void> {
    const redis = getRedis();
    const db = getDatabase();

    // Collect all keys
    const allKeys: string[] = [];
    let cursor = '0';
    do {
      const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', 'usage:*', 'COUNT', 100);
      cursor = nextCursor;
      allKeys.push(...keys);
    } while (cursor !== '0');

    if (allKeys.length === 0) return;

    // Pipeline all HGETALL calls
    const pipeline = redis.pipeline();
    for (const key of allKeys) {
      pipeline.hgetall(key);
    }
    const results = await pipeline.exec();

    // Parallelize DB upserts
    const upserts = allKeys.map(async (key, i) => {
      const [err, data] = results![i]!;
      if (err || !data) return;
      const hash = data as Record<string, string>;
      const messages = parseInt(hash['messages'] ?? '0', 10);
      const tokens = parseInt(hash['tokens'] ?? '0', 10);
      if (messages === 0 && tokens === 0) return;

      // Parse tenant ID and date from key: usage:{tenantId}:{YYYY-MM-DD}
      const parts = key.split(':');
      const tenantId = parts[1]!;
      const dateStr = parts[2]!;
      const date = new Date(dateStr);

      await db.tenantUsage.upsert({
        where: { tenantId_date: { tenantId, date } },
        create: { id: generateId(), tenantId, date, totalMessages: messages, totalTokens: tokens },
        update: { totalMessages: { increment: messages }, totalTokens: { increment: tokens } },
      });
    });

    await Promise.all(upserts);

    // Pipeline all DEL calls
    const delPipeline = redis.pipeline();
    for (const key of allKeys) {
      delPipeline.del(key);
    }
    await delPipeline.exec();
  }

  async getUsageHistory(tenantId: string, days: number = 30) {
    const db = getDatabase();
    const since = new Date();
    since.setDate(since.getDate() - days);

    return db.tenantUsage.findMany({
      where: {
        tenantId,
        date: { gte: since },
      },
      orderBy: { date: 'desc' },
    });
  }
}
