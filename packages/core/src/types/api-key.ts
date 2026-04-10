import { z } from 'zod';

export const ApiKeyTypeSchema = z.enum(['publishable', 'secret']);
export type ApiKeyType = z.infer<typeof ApiKeyTypeSchema>;

export const ApiKeySchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  type: ApiKeyTypeSchema,
  keyPrefix: z.string(),
  label: z.string().nullable().optional(),
  lastUsedAt: z.date().nullable().optional(),
  revokedAt: z.date().nullable().optional(),
  createdAt: z.date(),
});

export type ApiKey = z.infer<typeof ApiKeySchema>;
