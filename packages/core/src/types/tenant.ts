import { z } from 'zod';

export const PlatformSchema = z.enum(['WOOCOMMERCE', 'SHOPIFY', 'CUSTOM']);
export type Platform = z.infer<typeof PlatformSchema>;

export const TenantConfigSchema = z.object({
  colors: z
    .object({
      primary: z.string().optional(),
      secondary: z.string().optional(),
    })
    .optional(),
  avatar: z.string().url().optional(),
  welcomeMessage: z.string().optional(),
  contactInfo: z.string().optional(),
  botName: z.string().optional(),
  companyName: z.string().optional(),
});
export type TenantConfig = z.infer<typeof TenantConfigSchema>;

export const TenantSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  slug: z.string().min(1),
  domain: z.string().optional(),
  platform: PlatformSchema,
  siteUrl: z.string().url().optional(),
  config: TenantConfigSchema.default({}),
  settings: z.record(z.unknown()).default({}),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type Tenant = z.infer<typeof TenantSchema>;
