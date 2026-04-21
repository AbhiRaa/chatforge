import { z } from 'zod';

export const CreateTenantSchema = z.object({
  name: z.string().min(1),
  slug: z
    .string()
    .min(1)
    .regex(/^[a-z0-9-]+$/),
  domain: z.string().optional(),
});

export type CreateTenantInput = z.infer<typeof CreateTenantSchema>;

export const UpdateTenantSchema = z.object({
  name: z.string().min(1).optional(),
  domain: z.string().optional(),
  settings: z.record(z.unknown()).optional(),
  config: z.record(z.unknown()).optional(),
});

export type UpdateTenantInput = z.infer<typeof UpdateTenantSchema>;

export const WooCommerceConfigSchema = z
  .object({
    url: z.string().url(),
    consumerKey: z.string().min(10),
    consumerSecret: z.string().min(10),
  })
  .nullable();

export type WooCommerceConfigInput = z.infer<typeof WooCommerceConfigSchema>;

export const WidgetConfigSchema = z.object({
  tenantName: z.string().optional(),
  botName: z.string().max(60).optional(),
  headerTitle: z.string().max(60).optional(),
  companyName: z.string().optional(),
  darkMode: z.union([z.boolean(), z.enum(['auto', 'light', 'dark'])]).optional(),
  theme: z.object({
    primaryColor: z.string().optional(),
    secondaryColor: z.string().optional(),
    fontFamily: z.string().optional(),
    borderRadius: z.string().optional(),
  }).optional(),
  avatar: z.string().optional(),
  welcomeMessage: z.string().optional(),
  quickActions: z.array(z.string()).optional(),
  proactiveTrigger: z.object({
    message: z.string(),
    delayMs: z.number(),
  }).optional(),
  showPoweredBy: z.boolean().optional(),
  handoff: z.object({
    enabled: z.boolean().optional(),
    whatsappNumber: z.string().max(32).optional(),
    message: z.string().max(500).optional(),
    buttonText: z.string().max(30).optional(),
  }).optional(),
});

export const DEFAULT_HANDOFF_MESSAGE =
  'Would you like to continue this conversation on WhatsApp? Our team is available to help.';
export const DEFAULT_HANDOFF_BUTTON_TEXT = 'Chat on WhatsApp';

export type WidgetConfigInput = z.infer<typeof WidgetConfigSchema>;

// -----------------------------------------------------------------------------
// Integrations — tenant-controlled overrides for outbound-integration payloads.
// `webhookSourceName` surfaces in the lead webhook payload's `source` field so
// a tenant can brand it without the payload exposing ChatForge.
// -----------------------------------------------------------------------------
export const IntegrationsConfigSchema = z.object({
  webhookSourceName: z
    .string()
    .min(1)
    .max(64)
    .regex(
      /^[a-z0-9][a-z0-9_-]*$/,
      'Lowercase letters, digits, underscore, and dash only; must start with a letter or digit',
    )
    .optional(),
});

export type IntegrationsConfigInput = z.infer<typeof IntegrationsConfigSchema>;
