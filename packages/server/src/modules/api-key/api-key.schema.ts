import { z } from 'zod';
import { isValidOriginPattern } from './origin-matcher.js';

const OriginSchema = z
  .string()
  .refine(isValidOriginPattern, {
    message:
      "Must be an origin like 'https://example.com' or 'https://*.example.com' (no trailing slash, no path)",
  });

/**
 * Expiry presets. Kept as an enum rather than a free-form date so clients
 * send one of a small set of values; the server computes the absolute date.
 * `never` persists expiresAt=null.
 */
export const EXPIRY_PRESETS = ['never', '30d', '90d', '1y'] as const;
export type ExpiryPreset = (typeof EXPIRY_PRESETS)[number];

const EXPIRY_DAYS: Record<Exclude<ExpiryPreset, 'never'>, number> = {
  '30d': 30,
  '90d': 90,
  '1y': 365,
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function computeExpiresAt(preset: ExpiryPreset, now: Date = new Date()): Date | null {
  if (preset === 'never') return null;
  return new Date(now.getTime() + EXPIRY_DAYS[preset] * DAY_MS);
}

export const CreateApiKeySchema = z.object({
  tenantId: z.string().uuid(),
  type: z.enum(['publishable', 'secret']),
  label: z.string().optional(),
  allowedOrigins: z.array(OriginSchema).max(20).default([]),
  expiry: z.enum(EXPIRY_PRESETS).default('never'),
});

/**
 * Use the pre-parse `z.input` shape so callers constructing this directly
 * (onboarding bootstrap, tests) can omit the defaulted fields. Post-parse
 * values inside the service use `?? default` guards when skipping validation.
 */
export type CreateApiKeyInput = z.input<typeof CreateApiKeySchema>;

export const UpdateApiKeySchema = z
  .object({
    label: z.string().trim().max(64).nullable(),
    allowedOrigins: z.array(OriginSchema).max(20),
    expiry: z.enum(EXPIRY_PRESETS),
  })
  .partial();

export type UpdateApiKeyInput = z.infer<typeof UpdateApiKeySchema>;

export const RevokeApiKeySchema = z.object({
  keyId: z.string().uuid(),
});

export type RevokeApiKeyInput = z.infer<typeof RevokeApiKeySchema>;

export const RotateApiKeySchema = z.object({
  keyId: z.string().uuid(),
});

export type RotateApiKeyInput = z.infer<typeof RotateApiKeySchema>;

/** @deprecated prefer UpdateApiKeySchema which covers label + origins + expiry. */
export const RenameApiKeySchema = z.object({
  label: z.string().trim().max(64).nullable(),
});

export type RenameApiKeyInput = z.infer<typeof RenameApiKeySchema>;
