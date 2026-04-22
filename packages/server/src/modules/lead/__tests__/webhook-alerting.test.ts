import { beforeEach, describe, expect, it, vi } from 'vitest';
import { register } from 'prom-client';

const { mockSend, mockTenantFindUnique, mockUserFindFirst, mockLeadFindUnique } = vi.hoisted(() => ({
  mockSend: vi.fn(),
  mockTenantFindUnique: vi.fn(),
  mockUserFindFirst: vi.fn(),
  mockLeadFindUnique: vi.fn(),
}));

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    LLM_PROVIDER: 'openai' as const,
    OPENAI_API_KEY: 'test-key',
    EMAIL_FROM_ADDRESS: 'noreply@chatforge.dev',
    EMAIL_DOMAIN: 'mail.chatforge.dev',
  }),
}));

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    tenant: { findUnique: mockTenantFindUnique },
    user: { findFirst: mockUserFindFirst },
    lead: { findUnique: mockLeadFindUnique },
  }),
}));

vi.mock('../../email/email.module.js', () => ({
  getEmailProvider: () => ({
    name: 'mock',
    send: (...args: unknown[]) => mockSend(...args),
  }),
}));

import { leadWebhookDeadTotal } from '../../../middleware/metrics.js';
import { webhookDeadAlertHandler } from '../webhook-alerting.js';

const mockTenant = {
  id: 'tenant-1',
  name: 'Acme Widgets',
  slug: 'acme',
  config: {},
};

describe('webhookDeadAlertHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    register.resetMetrics();
    mockSend.mockResolvedValue({ messageId: 'm-1', provider: 'mock' });
    mockTenantFindUnique.mockResolvedValue(mockTenant);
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

    expect(mockSend).toHaveBeenCalledTimes(1);
    const args = mockSend.mock.calls[0]![0] as {
      to: { email: string };
      from: { email: string; name: string };
      subject: string;
      text: string;
      html?: string;
      tags?: string[];
    };
    expect(args.to.email).toBe('owner@tenant.com');
    expect(args.from.name).toBe('ChatForge');
    expect(args.from.email).toBe('noreply@chatforge.dev');
    expect(args.subject).toContain('Lead webhook delivery failed');
    expect(args.tags).toEqual(['webhook-dead-letter']);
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

  it('no tenant → warn, no send', async () => {
    mockTenantFindUnique.mockResolvedValueOnce(null);
    mockUserFindFirst.mockResolvedValue({ email: 'owner@tenant.com', name: 'Owner' });

    await webhookDeadAlertHandler({
      leadId: 'lead-missing-tenant',
      tenantId: 'tenant-gone',
      email: null,
      webhookUrl: 'https://hooks.example.com/leads',
      lastError: 'boom',
    });

    expect(mockSend).not.toHaveBeenCalled();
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

    expect(mockSend).not.toHaveBeenCalled();
    // dead counter still bumped
    const value = await leadWebhookDeadTotal.get();
    const match = value.values.find((v) => v.labels['tenant_id'] === 'tenant-2');
    expect(match?.value).toBe(1);
  });

  it('swallows provider throw — caller sees no exception', async () => {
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
    mockSend.mockRejectedValueOnce(new Error('Brevo outage'));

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

  it('log-only provider path → handler completes cleanly', async () => {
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
    mockSend.mockResolvedValueOnce({ messageId: 'log-1', provider: 'log-only' });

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
