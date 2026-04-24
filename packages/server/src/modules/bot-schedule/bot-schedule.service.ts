import { getDatabase } from '../../config/database.js';
import type {
  BotScheduleInput,
  HourWindow,
  OutOfHoursBehavior,
} from './bot-schedule.schema.js';
import { BotScheduleInputSchema } from './bot-schedule.schema.js';

export interface BotScheduleRecord {
  id: string;
  tenantId: string;
  enabled: boolean;
  timezone: string;
  hoursOfOperation: HourWindow[];
  outOfHoursMessage: string | null;
  outOfHoursBehavior: OutOfHoursBehavior;
  createdAt: Date;
  updatedAt: Date;
}

function normalize(
  row: {
    id: string;
    tenantId: string;
    enabled: boolean;
    timezone: string;
    hoursOfOperation: unknown;
    outOfHoursMessage: string | null;
    outOfHoursBehavior: string;
    createdAt: Date;
    updatedAt: Date;
  },
): BotScheduleRecord {
  const windows = Array.isArray(row.hoursOfOperation)
    ? (row.hoursOfOperation as HourWindow[])
    : [];
  return {
    id: row.id,
    tenantId: row.tenantId,
    enabled: row.enabled,
    timezone: row.timezone,
    hoursOfOperation: windows,
    outOfHoursMessage: row.outOfHoursMessage,
    outOfHoursBehavior: row.outOfHoursBehavior as OutOfHoursBehavior,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class BotScheduleService {
  async get(tenantId: string): Promise<BotScheduleRecord | null> {
    const db = getDatabase();
    const row = await db.botSchedule.findUnique({ where: { tenantId } });
    return row ? normalize(row) : null;
  }

  async upsert(tenantId: string, input: BotScheduleInput): Promise<BotScheduleRecord> {
    const parsed = BotScheduleInputSchema.parse(input);
    const db = getDatabase();

    const data = {
      enabled: parsed.enabled,
      timezone: parsed.timezone,
      hoursOfOperation: parsed.hoursOfOperation as unknown as object,
      outOfHoursMessage: parsed.outOfHoursMessage ?? null,
      outOfHoursBehavior: parsed.outOfHoursBehavior,
    };

    const row = await db.botSchedule.upsert({
      where: { tenantId },
      create: { tenantId, ...data },
      update: data,
    });

    return normalize(row);
  }
}
