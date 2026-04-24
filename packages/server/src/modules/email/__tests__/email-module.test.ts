import { describe, it, expect, beforeEach, vi } from 'vitest';

// We stub parseEnv so each test picks a specific provider path.
const mockEnv = {
  NODE_ENV: 'development' as 'development' | 'test' | 'production',
  BREVO_API_KEY: undefined as string | undefined,
  SMTP_HOST: undefined as string | undefined,
  SMTP_USER: undefined as string | undefined,
  SMTP_PASS: undefined as string | undefined,
  SMTP_PORT: 587,
};

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => mockEnv,
}));

import {
  createEmailProvider,
  resetEmailProvider,
  getEmailProvider,
  setEmailProvider,
} from '../email.module.js';
import { MockEmailProvider } from '../providers/mock-email-provider.js';

describe('email.module provider factory', () => {
  beforeEach(() => {
    resetEmailProvider();
    mockEnv.NODE_ENV = 'development';
    mockEnv.BREVO_API_KEY = undefined;
    mockEnv.SMTP_HOST = undefined;
    mockEnv.SMTP_USER = undefined;
    mockEnv.SMTP_PASS = undefined;
  });

  it('returns MockEmailProvider in test env', () => {
    mockEnv.NODE_ENV = 'test';
    expect(createEmailProvider().name).toBe('mock');
  });

  it('returns BrevoEmailProvider when BREVO_API_KEY set', () => {
    mockEnv.BREVO_API_KEY = 'brevo-key';
    expect(createEmailProvider().name).toBe('brevo');
  });

  it('returns SmtpEmailProvider when SMTP config complete', () => {
    mockEnv.SMTP_HOST = 'smtp.local';
    mockEnv.SMTP_USER = 'u';
    mockEnv.SMTP_PASS = 'p';
    expect(createEmailProvider().name).toBe('smtp');
  });

  it('returns LogOnlyEmailProvider when neither is configured', () => {
    expect(createEmailProvider().name).toBe('log-only');
  });

  it('prefers Brevo over SMTP when both are set', () => {
    mockEnv.BREVO_API_KEY = 'brevo-key';
    mockEnv.SMTP_HOST = 'smtp.local';
    mockEnv.SMTP_USER = 'u';
    mockEnv.SMTP_PASS = 'p';
    expect(createEmailProvider().name).toBe('brevo');
  });

  it('caches the singleton across calls', () => {
    const a = getEmailProvider();
    const b = getEmailProvider();
    expect(a).toBe(b);
  });

  it('setEmailProvider replaces the singleton', () => {
    const injected = new MockEmailProvider();
    setEmailProvider(injected);
    expect(getEmailProvider()).toBe(injected);
  });
});
