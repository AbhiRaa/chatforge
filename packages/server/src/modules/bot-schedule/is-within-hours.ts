import type { HourWindow } from './bot-schedule.schema.js';

export interface BotScheduleTimeContext {
  timezone: string;
  hoursOfOperation: HourWindow[];
}

interface TenantLocalParts {
  day: number;
  minutes: number;
}

/**
 * Compute the tenant-local weekday (0-6, Sunday=0) and minute-of-day for the
 * given instant. Uses `Intl.DateTimeFormat` with `timeZone` so the arithmetic
 * survives DST transitions — we never manipulate UTC offsets by hand.
 */
export function tenantLocalParts(
  timezone: string,
  at: Date,
): TenantLocalParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(at);
  const weekdayShort = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun';
  const hourStr = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minuteStr = parts.find((p) => p.type === 'minute')?.value ?? '00';

  // `hour12: false` can emit "24" at midnight on some ICU builds — normalize.
  const hourRaw = parseInt(hourStr, 10);
  const hour = hourRaw === 24 ? 0 : hourRaw;
  const minute = parseInt(minuteStr, 10);

  const WEEKDAY_MAP: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const day = WEEKDAY_MAP[weekdayShort] ?? 0;

  return { day, minutes: hour * 60 + minute };
}

function minutesFromHHmm(time: string): number {
  const [h, m] = time.split(':');
  return parseInt(h ?? '0', 10) * 60 + parseInt(m ?? '0', 10);
}

/**
 * Returns true iff `at` (UTC instant) falls inside any configured window
 * when converted to the tenant's local timezone. Empty windows => always false
 * (enabled with no windows === "bot is off").
 *
 * Windows cannot cross midnight (schema enforces start < end); to cover late
 * evening + early morning, admins must define two windows on two days.
 */
export function isWithinHours(
  schedule: BotScheduleTimeContext,
  at: Date,
): boolean {
  if (schedule.hoursOfOperation.length === 0) return false;

  const { day, minutes } = tenantLocalParts(schedule.timezone, at);

  for (const window of schedule.hoursOfOperation) {
    if (window.day !== day) continue;
    const startMin = minutesFromHHmm(window.start);
    const endMin = minutesFromHHmm(window.end);
    if (minutes >= startMin && minutes < endMin) {
      return true;
    }
  }

  return false;
}
