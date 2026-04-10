import { describe, it, expect, beforeEach, vi } from 'vitest';

describe('parseEnv', () => {
  beforeEach(() => {
    // Reset module registry so the cached _env is cleared between tests
    vi.resetModules();

    // Set minimum required env vars
    process.env.DATABASE_URL = 'postgresql://localhost:5432/test';
    process.env.JWT_SECRET = 'test-secret-at-least-16-chars';
  });

  it('returns a valid Env object', async () => {
    const { parseEnv } = await import('../env.js');
    const env = parseEnv();

    expect(env.DATABASE_URL).toBe('postgresql://localhost:5432/test');
    expect(env.NODE_ENV).toBe('test');
    expect(env.PORT).toBe(3000);
  });

  it('caches the result — two calls return the same reference', async () => {
    const { parseEnv } = await import('../env.js');
    const first = parseEnv();
    const second = parseEnv();

    expect(first).toBe(second);
  });

  it('exports EnvSchema', async () => {
    const { EnvSchema } = await import('../env.js');
    expect(EnvSchema).toBeDefined();
    expect(typeof EnvSchema.parse).toBe('function');
  });
});
