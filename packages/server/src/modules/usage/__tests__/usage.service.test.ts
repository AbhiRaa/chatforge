import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UsageService } from '../usage.service.js';

function createMockPipeline() {
  const commands: Array<{ cmd: string; args: unknown[] }> = [];
  const pipeline = {
    hgetall: vi.fn((...args: unknown[]) => { commands.push({ cmd: 'hgetall', args }); return pipeline; }),
    del: vi.fn((...args: unknown[]) => { commands.push({ cmd: 'del', args }); return pipeline; }),
    exec: vi.fn(async () => commands.map(() => [null, {}])),
    _commands: commands,
  };
  return pipeline;
}

const mockRedis = {
  hincrby: vi.fn(),
  hgetall: vi.fn(),
  scan: vi.fn(),
  del: vi.fn(),
  expire: vi.fn(),
  pipeline: vi.fn(() => createMockPipeline()),
};

const mockDb = {
  tenantUsage: {
    upsert: vi.fn(),
    findMany: vi.fn(),
  },
};

vi.mock('../../../config/redis.js', () => ({
  getRedis: () => mockRedis,
}));

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => mockDb,
}));

describe('UsageService', () => {
  let service: UsageService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new UsageService();
  });

  describe('trackMessage', () => {
    it('should increment Redis counters for messages, total, input, and output tokens', async () => {
      mockRedis.hincrby.mockResolvedValue(1);
      mockRedis.expire.mockResolvedValue(1);

      await service.trackMessage('tenant-1', { input: 100, output: 50 });

      expect(mockRedis.hincrby).toHaveBeenCalledTimes(4);
      const calls = mockRedis.hincrby.mock.calls;
      expect(calls[0]![0]).toMatch(/^usage:tenant-1:\d{4}-\d{2}-\d{2}$/);
      expect(calls[0]![1]).toBe('messages');
      expect(calls[0]![2]).toBe(1);
      expect(calls[1]![1]).toBe('tokens');
      expect(calls[1]![2]).toBe(150);
      expect(calls[2]![1]).toBe('inputTokens');
      expect(calls[2]![2]).toBe(100);
      expect(calls[3]![1]).toBe('outputTokens');
      expect(calls[3]![2]).toBe(50);
    });
  });

  describe('getRealtimeUsage', () => {
    it('should return current day counters from Redis', async () => {
      mockRedis.hgetall.mockResolvedValue({
        messages: '42',
        tokens: '12500',
        inputTokens: '9000',
        outputTokens: '3500',
      });

      const result = await service.getRealtimeUsage('tenant-1');

      expect(result.messages).toBe(42);
      expect(result.tokens).toBe(12500);
      expect(result.inputTokens).toBe(9000);
      expect(result.outputTokens).toBe(3500);
    });

    it('should return zeros when no data exists', async () => {
      mockRedis.hgetall.mockResolvedValue({});

      const result = await service.getRealtimeUsage('tenant-1');

      expect(result.messages).toBe(0);
      expect(result.tokens).toBe(0);
      expect(result.inputTokens).toBe(0);
      expect(result.outputTokens).toBe(0);
    });
  });

  describe('flushToDatabase', () => {
    it('should upsert usage records and clear Redis keys', async () => {
      mockRedis.scan
        .mockResolvedValueOnce(['0', ['usage:tenant-1:2026-04-10', 'usage:tenant-2:2026-04-10']]);

      const hgetallPipeline = createMockPipeline();
      hgetallPipeline.exec.mockResolvedValue([
        [null, { messages: '10', tokens: '5000' }],
        [null, { messages: '5', tokens: '2000' }],
      ]);
      const delPipeline = createMockPipeline();
      delPipeline.exec.mockResolvedValue([[null, 1], [null, 1]]);

      mockRedis.pipeline
        .mockReturnValueOnce(hgetallPipeline)
        .mockReturnValueOnce(delPipeline);

      mockDb.tenantUsage.upsert.mockResolvedValue({});

      await service.flushToDatabase();

      expect(mockDb.tenantUsage.upsert).toHaveBeenCalledTimes(2);
      expect(hgetallPipeline.hgetall).toHaveBeenCalledTimes(2);
      expect(delPipeline.del).toHaveBeenCalledTimes(2);
    });

    it('should skip keys with no data', async () => {
      mockRedis.scan.mockResolvedValueOnce(['0', ['usage:tenant-1:2026-04-10']]);

      const hgetallPipeline = createMockPipeline();
      hgetallPipeline.exec.mockResolvedValue([
        [null, { messages: '0', tokens: '0' }],
      ]);
      const delPipeline = createMockPipeline();
      delPipeline.exec.mockResolvedValue([[null, 1]]);

      mockRedis.pipeline
        .mockReturnValueOnce(hgetallPipeline)
        .mockReturnValueOnce(delPipeline);

      await service.flushToDatabase();

      expect(mockDb.tenantUsage.upsert).not.toHaveBeenCalled();
    });
  });

  describe('getUsageHistory', () => {
    it('should return usage records for the specified period', async () => {
      const records = [
        {
          id: '1',
          tenantId: 'tenant-1',
          date: new Date('2026-04-10'),
          totalMessages: 100,
          totalTokens: 50000,
          totalStorage: 0,
          createdAt: new Date(),
        },
      ];
      mockDb.tenantUsage.findMany.mockResolvedValue(records);

      const result = await service.getUsageHistory('tenant-1', 30);

      expect(result).toHaveLength(1);
      expect(result[0]!.totalMessages).toBe(100);
      expect(mockDb.tenantUsage.findMany).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-1',
          date: { gte: expect.any(Date) },
        },
        orderBy: { date: 'desc' },
      });
    });
  });
});
