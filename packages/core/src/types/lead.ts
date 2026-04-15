import { z } from 'zod';

export const LeadSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  conversationId: z.string().uuid().nullable(),
  name: z.string().nullable(),
  organization: z.string().nullable(),
  email: z.string().email().nullable(),
  phone: z.string().nullable(),
  interestedProduct: z.string().nullable(),
  type: z.enum(['warm', 'contact', 'customer', 'b2b']).default('warm'),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  tags: z.array(z.string()).default([]),
  productInterests: z.array(z.string()).default([]),
  visitorId: z.string().nullable(),
  source: z.string().default('chat'),
  webhookStatus: z
    .enum(['none', 'queued', 'delivered', 'failed_retrying', 'dead'])
    .default('none'),
  webhookRetryCount: z.number().int().default(0),
  webhookLastError: z.string().nullable().default(null),
  webhookLastAttemptAt: z.date().nullable().default(null),
  reviewed: z.boolean().default(false),
  metadata: z.record(z.unknown()).default({}),
  createdAt: z.date(),
});

export type Lead = z.infer<typeof LeadSchema>;
