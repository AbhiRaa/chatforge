import { z } from 'zod';

export const AnalyticsDailySchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  date: z.date(),
  totalChats: z.number().int().default(0),
  uniqueVisitors: z.number().int().default(0),
  avgMessagesPerChat: z.number().default(0),
  avgResponseTimeMs: z.number().default(0),
  topQuestions: z.array(z.object({ question: z.string(), count: z.number() })).default([]),
  productMentions: z.array(z.object({ product: z.string(), count: z.number() })).default([]),
  resolutionRate: z.number().default(0),
  peakHours: z.array(z.object({ hour: z.number(), count: z.number() })).default([]),
  totalLeads: z.number().int().default(0),
  handoffCount: z.number().int().default(0),
  createdAt: z.date(),
});

export type AnalyticsDaily = z.infer<typeof AnalyticsDailySchema>;
