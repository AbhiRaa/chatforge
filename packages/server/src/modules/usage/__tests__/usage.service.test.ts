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
  knowledgeDocument: {
    aggregate: vi.fn(),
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

    it('preserves totalTokens = inputTokens + outputTokens invariant', async () => {
      mockRedis.hincrby.mockResolvedValue(1);
      mockRedis.expire.mockResolvedValue(1);

      await service.trackMessage('tenant-a', { input: 237, output: 89 });

      const calls = mockRedis.hincrby.mock.calls;
      const total = calls.find((c) => c[1] === 'tokens')?.[2] as number;
      const input = calls.find((c) => c[1] === 'inputTokens')?.[2] as number;
      const output = calls.find((c) => c[1] === 'outputTokens')?.[2] as number;
      expect(total).toBe(input + output);
    });

    it('clamps negative inputs to zero', async () => {
      mockRedis.hincrby.mockResolvedValue(1);
      mockRedis.expire.mockResolvedValue(1);

      await service.trackMessage('tenant-1', { input: -5, output: -10 });

      const calls = mockRedis.hincrby.mock.calls;
      expect(calls.find((c) => c[1] === 'tokens')?.[2]).toBe(0);
      expect(calls.find((c) => c[1] === 'inputTokens')?.[2]).toBe(0);
      expect(calls.find((c) => c[1] === 'outputTokens')?.[2]).toBe(0);
    });

    it('scopes each tenant to its own Redis key', async () => {
      mockRedis.hincrby.mockResolvedValue(1);
      mockRedis.expire.mockResolvedValue(1);

      await service.trackMessage('tenant-a', { input: 10, output: 20 });
      await service.trackMessage('tenant-b', { input: 100, output: 200 });

      const tenantAKey = mockRedis.hincrby.mock.calls[0]![0] as string;
      const tenantBKey = mockRedis.hincrby.mock.calls[4]![0] as string;
      expect(tenantAKey).toMatch(/^usage:tenant-a:/);
      expect(tenantBKey).toMatch(/^usage:tenant-b:/);
      expect(tenantAKey).not.toBe(tenantBKey);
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
        [null, { messages: '10', tokens: '5000', inputTokens: '3500', outputTokens: '1500', apiCalls: '42' }],
        [null, { messages: '5', tokens: '2000', inputTokens: '1200', outputTokens: '800', apiCalls: '18' }],
      ]);
      const delPipeline = createMockPipeline();
      delPipeline.exec.mockResolvedValue([[null, 1], [null, 1]]);

      mockRedis.pipeline
        .mockReturnValueOnce(hgetallPipeline)
        .mockReturnValueOnce(delPipeline);

      mockDb.tenantUsage.upsert.mockResolvedValue({});

      await service.flushToDatabase();

      expect(mockDb.tenantUsage.upsert).toHaveBeenCalledTimes(2);

      const firstCall = mockDb.tenantUsage.upsert.mock.calls[0]![0];
      expect(firstCall.create).toMatchObject({
        tenantId: 'tenant-1',
        totalMessages: 10,
        totalTokens: 5000,
        inputTokens: 3500,
        outputTokens: 1500,
        apiCalls: 42,
      });
      expect(firstCall.update).toMatchObject({
        inputTokens: { increment: 3500 },
        outputTokens: { increment: 1500 },
        apiCalls: { increment: 42 },
      });
      expect(hgetallPipeline.hgetall).toHaveBeenCalledTimes(2);
      expect(delPipeline.del).toHaveBeenCalledTimes(2);
    });

    it('upserts zero-split correctly when usage metadata was missing', async () => {
      mockRedis.scan.mockResolvedValueOnce(['0', ['usage:tenant-3:2026-04-10']]);

      const hgetallPipeline = createMockPipeline();
      hgetallPipeline.exec.mockResolvedValue([
        [null, { messages: '2', tokens: '100', inputTokens: '0', outputTokens: '0' }],
      ]);
      const delPipeline = createMockPipeline();
      delPipeline.exec.mockResolvedValue([[null, 1]]);

      mockRedis.pipeline
        .mockReturnValueOnce(hgetallPipeline)
        .mockReturnValueOnce(delPipeline);

      mockDb.tenantUsage.upsert.mockResolvedValue({});

      await service.flushToDatabase();

      const call = mockDb.tenantUsage.upsert.mock.calls[0]![0];
      expect(call.create.inputTokens).toBe(0);
      expect(call.create.outputTokens).toBe(0);
      expect(call.create.totalTokens).toBe(100);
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

    it('should flush rows with only apiCalls (no messages or tokens yet)', async () => {
      mockRedis.scan.mockResolvedValueOnce(['0', ['usage:tenant-1:2026-04-10']]);

      const hgetallPipeline = createMockPipeline();
      hgetallPipeline.exec.mockResolvedValue([
        [null, { messages: '0', tokens: '0', apiCalls: '7' }],
      ]);
      const delPipeline = createMockPipeline();
      delPipeline.exec.mockResolvedValue([[null, 1]]);

      mockRedis.pipeline
        .mockReturnValueOnce(hgetallPipeline)
        .mockReturnValueOnce(delPipeline);

      mockDb.tenantUsage.upsert.mockResolvedValue({});

      await service.flushToDatabase();

      const call = mockDb.tenantUsage.upsert.mock.calls[0]![0];
      expect(call.create.apiCalls).toBe(7);
    });
  });

  describe('trackApiCall', () => {
    it('increments the apiCalls counter for the tenant', async () => {
      mockRedis.hincrby.mockResolvedValue(1);
      mockRedis.expire.mockResolvedValue(1);

      await service.trackApiCall('tenant-1');

      expect(mockRedis.hincrby).toHaveBeenCalledTimes(1);
      const [key, field, delta] = mockRedis.hincrby.mock.calls[0]!;
      expect(key).toMatch(/^usage:tenant-1:\d{4}-\d{2}-\d{2}$/);
      expect(field).toBe('apiCalls');
      expect(delta).toBe(1);
    });

    it('scopes counters to each tenant', async () => {
      mockRedis.hincrby.mockResolvedValue(1);
      mockRedis.expire.mockResolvedValue(1);

      await service.trackApiCall('tenant-a');
      await service.trackApiCall('tenant-b');

      expect((mockRedis.hincrby.mock.calls[0]![0] as string)).toMatch(/^usage:tenant-a:/);
      expect((mockRedis.hincrby.mock.calls[1]![0] as string)).toMatch(/^usage:tenant-b:/);
    });
  });

  describe('recomputeStorage', () => {
    it('upserts today row with the SUM of fileSize for the tenant', async () => {
      mockDb.knowledgeDocument.aggregate.mockResolvedValueOnce({
        _sum: { fileSize: 12345 },
      });
      mockDb.tenantUsage.upsert.mockResolvedValueOnce({});

      await service.recomputeStorage('tenant-1');

      expect(mockDb.knowledgeDocument.aggregate).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1' },
        _sum: { fileSize: true },
      });
      const upsert = mockDb.tenantUsage.upsert.mock.calls[0]![0];
      expect(upsert.create).toMatchObject({ tenantId: 'tenant-1', totalStorage: 12345 });
      expect(upsert.update).toMatchObject({ totalStorage: 12345 });
    });

    it('handles a tenant with no documents (sum is null)', async () => {
      mockDb.knowledgeDocument.aggregate.mockResolvedValueOnce({
        _sum: { fileSize: null },
      });
      mockDb.tenantUsage.upsert.mockResolvedValueOnce({});

      await service.recomputeStorage('empty-tenant');

      const upsert = mockDb.tenantUsage.upsert.mock.calls[0]![0];
      expect(upsert.create.totalStorage).toBe(0);
      expect(upsert.update.totalStorage).toBe(0);
    });

    it('uses absolute set semantics — re-running does not double-count', async () => {
      mockDb.knowledgeDocument.aggregate.mockResolvedValue({
        _sum: { fileSize: 5000 },
      });
      mockDb.tenantUsage.upsert.mockResolvedValue({});

      await service.recomputeStorage('tenant-1');
      await service.recomputeStorage('tenant-1');

      const firstUpdate = mockDb.tenantUsage.upsert.mock.calls[0]![0].update;
      const secondUpdate = mockDb.tenantUsage.upsert.mock.calls[1]![0].update;
      // Update is `set` (number), not `{ increment }` — re-running yields
      // the same final value, not a doubled one.
      expect(firstUpdate.totalStorage).toBe(5000);
      expect(secondUpdate.totalStorage).toBe(5000);
      expect(typeof firstUpdate.totalStorage).toBe('number');
    });

    it('isolates storage by tenant', async () => {
      mockDb.knowledgeDocument.aggregate
        .mockResolvedValueOnce({ _sum: { fileSize: 100 } })
        .mockResolvedValueOnce({ _sum: { fileSize: 999 } });
      mockDb.tenantUsage.upsert.mockResolvedValue({});

      await service.recomputeStorage('tenant-a');
      await service.recomputeStorage('tenant-b');

      const a = mockDb.tenantUsage.upsert.mock.calls[0]![0];
      const b = mockDb.tenantUsage.upsert.mock.calls[1]![0];
      expect(a.create.tenantId).toBe('tenant-a');
      expect(a.create.totalStorage).toBe(100);
      expect(b.create.tenantId).toBe('tenant-b');
      expect(b.create.totalStorage).toBe(999);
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
