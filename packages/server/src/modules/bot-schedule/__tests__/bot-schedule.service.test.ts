import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockFindUnique = vi.fn();
const mockUpsert = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    botSchedule: {
      findUnique: mockFindUnique,
      upsert: mockUpsert,
    },
  }),
}));

import { BotScheduleService } from '../bot-schedule.service.js';
import { BotScheduleInputSchema } from '../bot-schedule.schema.js';

describe('BotScheduleService', () => {
  const service = new BotScheduleService();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns null when no schedule row exists', async () => {
    mockFindUnique.mockResolvedValueOnce(null);
    expect(await service.get('tenant-1')).toBeNull();
  });

  it('normalizes hoursOfOperation JSON into the typed array', async () => {
    mockFindUnique.mockResolvedValueOnce({
      id: 'bs-1',
      tenantId: 'tenant-1',
      enabled: true,
      timezone: 'Asia/Kolkata',
      hoursOfOperation: [{ day: 1, start: '09:00', end: '18:00' }],
      outOfHoursMessage: 'Closed',
      outOfHoursBehavior: 'message_only',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const record = await service.get('tenant-1');
    expect(record?.hoursOfOperation).toEqual([
      { day: 1, start: '09:00', end: '18:00' },
    ]);
    expect(record?.outOfHoursBehavior).toBe('message_only');
  });

  it('upsert validates input via Zod before writing', async () => {
    mockUpsert.mockResolvedValueOnce({
      id: 'bs-1',
      tenantId: 'tenant-1',
      enabled: true,
      timezone: 'Asia/Kolkata',
      hoursOfOperation: [{ day: 1, start: '09:00', end: '18:00' }],
      outOfHoursMessage: null,
      outOfHoursBehavior: 'message_only',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await service.upsert('tenant-1', {
      enabled: true,
      timezone: 'Asia/Kolkata',
      hoursOfOperation: [{ day: 1, start: '09:00', end: '18:00' }],
      outOfHoursBehavior: 'message_only',
    });

    expect(mockUpsert).toHaveBeenCalledOnce();
    const call = mockUpsert.mock.calls[0]?.[0];
    expect(call.where).toEqual({ tenantId: 'tenant-1' });
    expect(call.create.timezone).toBe('Asia/Kolkata');
  });

  it('upsert rejects invalid timezone', async () => {
    await expect(
      service.upsert('tenant-1', {
        enabled: true,
        timezone: 'Not/A_Real_Zone',
        hoursOfOperation: [],
        outOfHoursBehavior: 'message_only',
      }),
    ).rejects.toThrow(/Invalid IANA timezone/);
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('schema rejects end ≤ start', () => {
    const result = BotScheduleInputSchema.safeParse({
      enabled: true,
      timezone: 'UTC',
      hoursOfOperation: [{ day: 1, start: '18:00', end: '09:00' }],
      outOfHoursBehavior: 'message_only',
    });
    expect(result.success).toBe(false);
  });

  it('schema accepts omitted outOfHoursBehavior and defaults to message_only', () => {
    const result = BotScheduleInputSchema.safeParse({
      enabled: true,
      timezone: 'UTC',
      hoursOfOperation: [],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.outOfHoursBehavior).toBe('message_only');
    }
  });

  it('schema caps total windows at 21', () => {
    const twentyTwo = Array.from({ length: 22 }, () => ({
      day: 1,
      start: '09:00',
      end: '18:00',
    }));
    const result = BotScheduleInputSchema.safeParse({
      enabled: true,
      timezone: 'UTC',
      hoursOfOperation: twentyTwo,
      outOfHoursBehavior: 'message_only',
    });
    expect(result.success).toBe(false);
  });
});
