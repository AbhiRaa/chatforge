import { beforeEach, describe, expect, it, vi } from 'vitest';
import { register } from 'prom-client';

const { mockSendEmail, mockUserFindFirst, mockLeadFindUnique } = vi.hoisted(() => ({
  mockSendEmail: vi.fn(),
  mockUserFindFirst: vi.fn(),
  mockLeadFindUnique: vi.fn(),
}));

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    LLM_PROVIDER: 'openai' as const,
    OPENAI_API_KEY: 'test-key',
    SMTP_HOST: undefined,
    SMTP_PORT: 587,
    SMTP_USER: undefined,
    SMTP_PASS: undefined,
    SMTP_FROM: 'noreply@chatforge.dev',
  }),
}));

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    user: { findFirst: mockUserFindFirst },
    lead: { findUnique: mockLeadFindUnique },
  }),
}));

vi.mock('../../../lib/email.js', () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

import { leadWebhookDeadTotal } from '../../../middleware/metrics.js';
import { webhookDeadAlertHandler } from '../webhook-alerting.js';

describe('webhookDeadAlertHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    register.resetMetrics();
    mockSendEmail.mockResolvedValue(undefined);
  });

  it('sends an alert email to the tenant owner with lead + delivery context', async () => {
    mockUserFindFirst.mockResolvedValue({ email: 'owner@tenant.com', name: 'Owner' });
    mockLeadFindUnique.mockResolvedValue({
      name: 'Dr Jane Smith',
      email: 'jane@example.com',
      phone: '+919876543210',
      type: 'contact',
      priority: 'high',
      score: 72,
      createdAt: new Date('2026-04-01T10:00:00Z'),
    });

    await webhookDeadAlertHandler({
      leadId: 'lead-abc',
      tenantId: 'tenant-1',
      email: 'jane@example.com',
      webhookUrl: 'https://hooks.example.com/leads',
      lastError: 'ECONNREFUSED',
      retryCount: 3,
    });

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const args = mockSendEmail.mock.calls[0]![0] as {
      to: string;
      subject: string;
      text: string;
      html?: string;
    };
    expect(args.to).toBe('owner@tenant.com');
    expect(args.subject).toContain('Lead webhook delivery failed');
    // body carries the key fields
    expect(args.text).toContain('Dr Jane Smith');
    expect(args.text).toContain('jane@example.com');
    expect(args.text).toContain('+919876543210');
    expect(args.text).toContain('contact');
    expect(args.text).toContain('high');
    expect(args.text).toContain('72');
    expect(args.text).toContain('https://hooks.example.com/leads');
    expect(args.text).toContain('ECONNREFUSED');
    expect(args.text).toContain('3');
    expect(args.text).toContain('tenant webhook config');
    expect(args.html).toContain('Dr Jane Smith');
    expect(args.html).toContain('ECONNREFUSED');
  });

  it('increments leadWebhookDeadTotal for the tenant', async () => {
    mockUserFindFirst.mockResolvedValue({ email: 'owner@tenant.com', name: 'Owner' });
    mockLeadFindUnique.mockResolvedValue(null);

    await webhookDeadAlertHandler({
      leadId: 'lead-x',
      tenantId: 'tenant-xyz',
      email: null,
      webhookUrl: 'https://hooks.example.com/leads',
      lastError: 'boom',
    });

    const value = await leadWebhookDeadTotal.get();
    const match = value.values.find((v) => v.labels['tenant_id'] === 'tenant-xyz');
    expect(match?.value).toBe(1);
  });

  it('no owner → warn, no send', async () => {
    mockUserFindFirst.mockResolvedValue(null);
    mockLeadFindUnique.mockResolvedValue(null);

    await webhookDeadAlertHandler({
      leadId: 'lead-noop',
      tenantId: 'tenant-2',
      email: null,
      webhookUrl: 'https://hooks.example.com/leads',
      lastError: 'boom',
    });

    expect(mockSendEmail).not.toHaveBeenCalled();
    // dead counter still bumped
    const value = await leadWebhookDeadTotal.get();
    const match = value.values.find((v) => v.labels['tenant_id'] === 'tenant-2');
    expect(match?.value).toBe(1);
  });

  it('swallows sendEmail throw — caller sees no exception', async () => {
    mockUserFindFirst.mockResolvedValue({ email: 'owner@tenant.com', name: 'Owner' });
    mockLeadFindUnique.mockResolvedValue({
      name: 'X',
      email: null,
      phone: null,
      type: 'contact',
      priority: 'normal',
      score: 10,
      createdAt: new Date(),
    });
    mockSendEmail.mockRejectedValueOnce(new Error('SMTP outage'));

    await expect(
      webhookDeadAlertHandler({
        leadId: 'lead-smtp',
        tenantId: 'tenant-3',
        email: null,
        webhookUrl: 'https://hooks.example.com/leads',
        lastError: 'boom',
        retryCount: 3,
      }),
    ).resolves.toBeUndefined();
  });

  it('SMTP not configured path → sendEmail resolves quietly; handler completes', async () => {
    // The real sendEmail() falls through to a log line (no throw) when SMTP
    // env vars are missing — mirror that behaviour here and assert the
    // handler returns without error.
    mockUserFindFirst.mockResolvedValue({ email: 'owner@tenant.com', name: 'Owner' });
    mockLeadFindUnique.mockResolvedValue({
      name: 'X',
      email: null,
      phone: null,
      type: 'contact',
      priority: 'normal',
      score: 10,
      createdAt: new Date(),
    });
    mockSendEmail.mockResolvedValueOnce(undefined);

    await expect(
      webhookDeadAlertHandler({
        leadId: 'lead-smtp-missing',
        tenantId: 'tenant-4',
        email: null,
        webhookUrl: 'https://hooks.example.com/leads',
        lastError: 'nope',
        retryCount: 3,
      }),
    ).resolves.toBeUndefined();
  });
});
