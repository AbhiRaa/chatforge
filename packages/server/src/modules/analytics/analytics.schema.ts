import { z } from 'zod';

export const TrackEventSchema = z.object({
  eventType: z.string().min(1),
  payload: z.record(z.unknown()).default({}),
});

export type TrackEventInput = z.infer<typeof TrackEventSchema>;

export const GetAnalyticsSchema = z.object({
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  eventType: z.string().optional(),
});

export type GetAnalyticsInput = z.infer<typeof GetAnalyticsSchema>;
