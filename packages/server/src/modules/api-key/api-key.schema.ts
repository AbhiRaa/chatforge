import { z } from 'zod';

export const CreateApiKeySchema = z.object({
  tenantId: z.string().uuid(),
  type: z.enum(['publishable', 'secret']),
  label: z.string().optional(),
});

export type CreateApiKeyInput = z.infer<typeof CreateApiKeySchema>;

export const RevokeApiKeySchema = z.object({
  keyId: z.string().uuid(),
});

export type RevokeApiKeyInput = z.infer<typeof RevokeApiKeySchema>;

export const RotateApiKeySchema = z.object({
  keyId: z.string().uuid(),
});

export type RotateApiKeyInput = z.infer<typeof RotateApiKeySchema>;

export const RenameApiKeySchema = z.object({
  label: z.string().trim().max(64).nullable(),
});

export type RenameApiKeyInput = z.infer<typeof RenameApiKeySchema>;
