import { PrismaClient } from '@prisma/client';
import { parseEnv } from './env.js';

let prisma: PrismaClient | undefined;

export function getDatabase(): PrismaClient {
  if (!prisma) {
    const env = parseEnv();
    const url = new URL(env.DATABASE_URL);
    url.searchParams.set('connection_limit', '20');
    url.searchParams.set('pool_timeout', '20');

    prisma = new PrismaClient({
      datasourceUrl: url.toString(),
    });
  }
  return prisma;
}

export async function disconnectDatabase(): Promise<void> {
  if (prisma) {
    await prisma.$disconnect();
    prisma = undefined;
  }
}
