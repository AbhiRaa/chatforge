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

  /**
   * Feature flag for Phase 3 signal-based lead reducer. When '1', signals are
   * emitted and the reducer is the canonical lead writer. When '0', falls back
   * to the direct leadService.capture path. Removed in Phase 5 after a cycle.
   */
  LEAD_REDUCER_ENABLED: z.enum(['0', '1']).default('1'),

  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('noreply@chatforge.dev'),
});

export type Env = z.infer<typeof EnvSchema>;

let _env: Env | undefined;

export function parseEnv(): Env {
  if (!_env) _env = EnvSchema.parse(process.env);
  return _env;
}
