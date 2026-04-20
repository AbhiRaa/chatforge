import { z } from 'zod';
import { strongPasswordSchema } from '../auth/auth.schema.js';

export const OnboardTenantSchema = z.object({
  name: z.string().min(1),
  slug: z
    .string()
    .min(1)
    .regex(/^[a-z0-9-]+$/),
  domain: z.string().optional(),
  platform: z.enum(['WOOCOMMERCE', 'SHOPIFY', 'CUSTOM']).default('CUSTOM'),
  siteUrl: z.string().url().optional(),
  adminEmail: z.string().email(),
  adminName: z.string().min(1),
  adminPassword: strongPasswordSchema.optional(),
  config: z.record(z.unknown()).optional(),
});

export type OnboardTenantInput = z.input<typeof OnboardTenantSchema>;
