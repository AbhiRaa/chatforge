import { z } from 'zod';

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  API_BASE_URL: z.string().url().default('http://localhost:3000'),

  DATABASE_URL: z.string(),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  JWT_SECRET: z.string().min(16),
  JWT_EXPIRES_IN: z.string().default('15m'),
  REFRESH_TOKEN_EXPIRES_IN: z.string().default('30d'),

  /**
   * 32-byte key (base64-encoded) used to encrypt integration credentials
   * (e.g. WooCommerce consumer secrets) at rest in `tenant.config`.
   * Generate with: `openssl rand -base64 32`.
   */
  ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, {
      message: 'ENCRYPTION_KEY must be a base64-encoded 32-byte key (generate with: openssl rand -base64 32)',
    }),

  LLM_PROVIDER: z.enum(['openai', 'anthropic']).default('openai'),
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),

  EMBEDDING_PROVIDER: z.enum(['openai']).default('openai'),
  EMBEDDING_MODEL: z.string().default('text-embedding-3-small'),
  VECTOR_DIMENSIONS: z.coerce.number().default(1536),

  CORS_ORIGINS: z.string().default('http://localhost:5173'),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(60000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().default(60),

  BULL_REDIS_URL: z.string().default('redis://localhost:6379'),

  /** Conversation inactivity timeout in ms. Default: 30 minutes. */
  CONVERSATION_INACTIVITY_MS: z.coerce.number().default(30 * 60 * 1000),

  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('noreply@chatforge.dev'),

  /**
   * Brevo transactional email API key. When set, the email module dispatches
   * through Brevo; when unset the factory falls back to SMTP (if configured)
   * and finally to the log-only provider. See docs/design/email-webhook-audit.md.
   */
  BREVO_API_KEY: z.string().optional(),
  /** Default `from.email` for admin-facing emails (password reset, dead-letter alerts). */
  EMAIL_FROM_ADDRESS: z.string().default('noreply@chatforge.dev'),
  /** Domain used to build tenant-scoped `from` addresses for end-user email. */
  EMAIL_DOMAIN: z.string().default('mail.chatforge.dev'),
});

export type Env = z.infer<typeof EnvSchema>;

let _env: Env | undefined;

export function parseEnv(): Env {
  if (!_env) _env = EnvSchema.parse(process.env);
  return _env;
}
