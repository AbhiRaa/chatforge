import { z } from 'zod';

export const TenantUsageSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  date: z.date(),
  totalMessages: z.number().int().default(0),
  totalTokens: z.number().int().default(0),
  totalStorage: z.number().int().default(0),
  createdAt: z.date(),
});

export type TenantUsage = z.infer<typeof TenantUsageSchema>;
