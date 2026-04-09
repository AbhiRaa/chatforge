import Redis from 'ioredis';
import { parseEnv } from './env.js';

let redis: Redis | undefined;

export function getRedis(): Redis {
  if (!redis) {
    const env = parseEnv();
    redis = new Redis(env.REDIS_URL);
  }
  return redis;
}

export async function disconnectRedis(): Promise<void> {
  if (redis) {
    await redis.quit();
    redis = undefined;
  }
}
