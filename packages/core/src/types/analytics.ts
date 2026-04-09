import { z } from 'zod';

export const AnalyticsEventSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  eventType: z.string(),
  payload: z.record(z.unknown()).default({}),
  createdAt: z.date(),
});

export type AnalyticsEvent = z.infer<typeof AnalyticsEventSchema>;
