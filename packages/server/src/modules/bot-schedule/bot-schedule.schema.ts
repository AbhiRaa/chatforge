import { z } from 'zod';

/**
 * IANA timezone validator. `Intl.DateTimeFormat` throws a RangeError on invalid
 * timezone strings — we use that to accept any tz the host Node build knows
 * about (usually the full ICU set in production builds).
 */
function isValidIanaTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const HourWindowSchema = z
  .object({
    /** 0 = Sunday, 6 = Saturday (matches JS Date.getDay convention). */
    day: z.number().int().min(0).max(6),
    /** HH:mm in 24-hour format, tenant-local time. */
    start: z.string().regex(TIME_PATTERN, 'start must be HH:mm (24-hour)'),
    end: z.string().regex(TIME_PATTERN, 'end must be HH:mm (24-hour)'),
  })
  .refine((w) => w.start < w.end, {
    message: 'end must be after start (windows cannot cross midnight)',
    path: ['end'],
  });

export type HourWindow = z.infer<typeof HourWindowSchema>;

export const OUT_OF_HOURS_BEHAVIORS = [
  'message_only',
  'offer_handoff',
  'capture_lead',
] as const;

export type OutOfHoursBehavior = (typeof OUT_OF_HOURS_BEHAVIORS)[number];

export const BotScheduleInputSchema = z.object({
  enabled: z.boolean(),
  timezone: z
    .string()
    .min(1)
    .refine(isValidIanaTimezone, { message: 'Invalid IANA timezone' }),
  /** Max 3 windows per day × 7 days = 21 total. Client-side editor enforces per-day cap. */
  hoursOfOperation: z.array(HourWindowSchema).max(21),
  outOfHoursMessage: z.string().max(500).nullable().optional(),
  outOfHoursBehavior: z.enum(OUT_OF_HOURS_BEHAVIORS).default('message_only'),
});

export type BotScheduleInput = z.infer<typeof BotScheduleInputSchema>;
