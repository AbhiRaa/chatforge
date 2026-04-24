import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockDb = {
  apiKey: { findUnique: vi.fn() },
  tenant: { findUnique: vi.fn() },
};

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => mockDb,
}));

import { WidgetService } from '../widget.service.js';

const baseTenant = {
  id: 'tenant-1',
  name: 'Acme Corp',
  apiKey: 'pk_test',
};

describe('WidgetService.getConfigByApiKey', () => {
  let service: WidgetService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new WidgetService();
  });

  it('reads canonical config shape (theme, quickActions, proactiveTrigger at root)', async () => {
    mockDb.apiKey.findUnique.mockResolvedValue(null);
    mockDb.tenant.findUnique.mockResolvedValue({
      ...baseTenant,
      config: {
        companyName: 'Acme Brand',
        botName: 'AcmeBot',
        headerTitle: 'Support',
        avatar: 'https://example.com/a.png',
        welcomeMessage: 'Welcome!',
        theme: {
          primaryColor: '#ff0000',
          secondaryColor: '#00ff00',
          fontFamily: 'Inter, sans-serif',
          borderRadius: '8px',
        },
        quickActions: ['Hours', 'Pricing', 'Contact'],
        proactiveTrigger: { message: 'Need help?', delayMs: 5000 },
        showPoweredBy: true,
      },
    });

    const result = await service.getConfigByApiKey('pk_test');

    expect(result).toMatchObject({
      tenantName: 'Acme Brand',
      botName: 'AcmeBot',
      headerTitle: 'Support',
      avatar: 'https://example.com/a.png',
      welcomeMessage: 'Welcome!',
      theme: {
        primaryColor: '#ff0000',
        secondaryColor: '#00ff00',
        fontFamily: 'Inter, sans-serif',
        borderRadius: '8px',
      },
      quickActions: ['Hours', 'Pricing', 'Contact'],
      proactiveTrigger: { message: 'Need help?', delayMs: 5000 },
      showPoweredBy: true,
    });
  });

  it('defaults showPoweredBy to false and omits headerTitle when unset', async () => {
    mockDb.apiKey.findUnique.mockResolvedValue(null);
    mockDb.tenant.findUnique.mockResolvedValue({ ...baseTenant, config: {} });

    const result = await service.getConfigByApiKey('pk_test');

    expect(result.showPoweredBy).toBe(false);
    expect(result.headerTitle).toBeUndefined();
  });

  it('falls back tenantName/botName to tenant.name when companyName/botName missing', async () => {
    mockDb.apiKey.findUnique.mockResolvedValue(null);
    mockDb.tenant.findUnique.mockResolvedValue({ ...baseTenant, config: {} });

    const result = await service.getConfigByApiKey('pk_test');

    expect(result.tenantName).toBe('Acme Corp');
    expect(result.botName).toBe('Acme Corp');
  });

  it('applies theme defaults when config.theme is missing', async () => {
    mockDb.apiKey.findUnique.mockResolvedValue(null);
    mockDb.tenant.findUnique.mockResolvedValue({ ...baseTenant, config: {} });

    const result = await service.getConfigByApiKey('pk_test');

    expect(result.theme).toEqual({
      primaryColor: '#009688',
      secondaryColor: '#f5f7fa',
      fontFamily: 'inherit',
      borderRadius: '14px',
    });
    expect(result.welcomeMessage).toBe('Hi! How can I help you today?');
    expect(result.quickActions).toEqual([]);
    expect(result.proactiveTrigger).toBeUndefined();
    expect(result.darkMode).toBeUndefined();
  });

  it('omits proactiveTrigger when message is empty', async () => {
    mockDb.apiKey.findUnique.mockResolvedValue(null);
    mockDb.tenant.findUnique.mockResolvedValue({
      ...baseTenant,
      config: { proactiveTrigger: { message: '', delayMs: 5000 } },
    });

    const result = await service.getConfigByApiKey('pk_test');

    expect(result.proactiveTrigger).toBeUndefined();
  });

  it('includes darkMode only when value matches enum', async () => {
    mockDb.apiKey.findUnique.mockResolvedValue(null);

    for (const dm of ['auto', 'light', 'dark'] as const) {
      mockDb.tenant.findUnique.mockResolvedValue({ ...baseTenant, config: { darkMode: dm } });
      const result = await service.getConfigByApiKey('pk_test');
      expect(result.darkMode).toBe(dm);
    }

    mockDb.tenant.findUnique.mockResolvedValue({ ...baseTenant, config: { darkMode: true } });
    const ignored = await service.getConfigByApiKey('pk_test');
    expect(ignored.darkMode).toBeUndefined();
  });

  it('throws 404 when no tenant is found', async () => {
    mockDb.apiKey.findUnique.mockResolvedValue(null);
    mockDb.tenant.findUnique.mockResolvedValue(null);

    await expect(service.getConfigByApiKey('pk_missing')).rejects.toMatchObject({
      statusCode: 404,
      code: 'TENANT_NOT_FOUND',
    });
  });

  it('prefers ApiKey table over legacy tenant.apiKey', async () => {
    mockDb.apiKey.findUnique.mockResolvedValue({
      type: 'publishable',
      revokedAt: null,
      allowedOrigins: [],
      expiresAt: null,
      tenant: { ...baseTenant, name: 'From ApiKey', config: {} },
    });
    mockDb.tenant.findUnique.mockResolvedValue({ ...baseTenant, name: 'Legacy', config: {} });

    const result = await service.getConfigByApiKey('pk_test');

    expect(result.tenantName).toBe('From ApiKey');
    expect(mockDb.tenant.findUnique).not.toHaveBeenCalled();
  });

  describe('expiry and origin enforcement', () => {
    it('throws API_KEY_EXPIRED when expiresAt is in the past', async () => {
      mockDb.apiKey.findUnique.mockResolvedValue({
        type: 'publishable',
        revokedAt: null,
        allowedOrigins: [],
        expiresAt: new Date(Date.now() - 86_400_000),
        tenant: { ...baseTenant, config: {} },
      });

      await expect(service.getConfigByApiKey('pk_stale')).rejects.toMatchObject({
        statusCode: 401,
        code: 'API_KEY_EXPIRED',
      });
    });

    it('throws ORIGIN_NOT_ALLOWED when origin does not match allowedOrigins', async () => {
      mockDb.apiKey.findUnique.mockResolvedValue({
        type: 'publishable',
        revokedAt: null,
        allowedOrigins: ['https://acme.local'],
        expiresAt: null,
        tenant: { ...baseTenant, config: {} },
      });

      await expect(
        service.getConfigByApiKey('pk_pinned', 'https://evil.com'),
      ).rejects.toMatchObject({
        statusCode: 401,
        code: 'ORIGIN_NOT_ALLOWED',
      });
    });

    it('allows matching origin', async () => {
      mockDb.apiKey.findUnique.mockResolvedValue({
        type: 'publishable',
        revokedAt: null,
        allowedOrigins: ['https://acme.local'],
        expiresAt: null,
        tenant: { ...baseTenant, config: {} },
      });
      const result = await service.getConfigByApiKey('pk_pinned', 'https://acme.local');
      expect(result.tenantName).toBe('Acme Corp');
    });

    it('allows any origin when allowedOrigins is empty (backward-compat)', async () => {
      mockDb.apiKey.findUnique.mockResolvedValue({
        type: 'publishable',
        revokedAt: null,
        allowedOrigins: [],
        expiresAt: null,
        tenant: { ...baseTenant, config: {} },
      });
      const result = await service.getConfigByApiKey('pk_open', 'https://whatever.com');
      expect(result.tenantName).toBe('Acme Corp');
    });

    it('throws 404 when tenant is soft-deleted', async () => {
      mockDb.apiKey.findUnique.mockResolvedValue({
        type: 'publishable',
        revokedAt: null,
        allowedOrigins: [],
        expiresAt: null,
        tenant: { ...baseTenant, config: {}, deletedAt: new Date() },
      });
      await expect(service.getConfigByApiKey('pk_any')).rejects.toMatchObject({
        statusCode: 404,
        code: 'TENANT_NOT_FOUND',
      });
    });
  });

  it('falls back to legacy tenant.apiKey when ApiKey is revoked', async () => {
    mockDb.apiKey.findUnique.mockResolvedValue({
      revokedAt: new Date(),
      tenant: { ...baseTenant, name: 'Should Skip', config: {} },
    });
    mockDb.tenant.findUnique.mockResolvedValue({ ...baseTenant, name: 'Legacy Hit', config: {} });

    const result = await service.getConfigByApiKey('pk_test');

    expect(result.tenantName).toBe('Legacy Hit');
  });
});
