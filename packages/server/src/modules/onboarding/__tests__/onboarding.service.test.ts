import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OnboardingService } from '../onboarding.service.js';

const mockDb = {
  tenant: {
    findUnique: vi.fn(),
    create: vi.fn(),
  },
  user: {
    create: vi.fn(),
  },
  apiKey: {
    create: vi.fn(),
  },
};

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => mockDb,
}));

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    API_BASE_URL: 'http://localhost:3000',
  }),
}));

describe('OnboardingService', () => {
  let service: OnboardingService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new OnboardingService();

    mockDb.tenant.findUnique.mockResolvedValue(null);
    mockDb.tenant.create.mockImplementation(({ data }: { data: Record<string, unknown> }) => ({
      id: data['id'],
      name: data['name'],
      slug: data['slug'],
      domain: data['domain'] ?? null,
      platform: data['platform'] ?? 'CUSTOM',
      siteUrl: data['siteUrl'] ?? null,
      config: data['config'] ?? {},
      settings: {},
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    mockDb.user.create.mockImplementation(({ data }: { data: Record<string, unknown> }) => ({
      id: data['id'],
      email: data['email'],
      name: data['name'],
      role: data['role'],
      tenantId: data['tenantId'],
      createdAt: new Date(),
    }));
    mockDb.apiKey.create.mockImplementation(({ data }: { data: Record<string, unknown> }) => ({
      id: data['id'],
      tenantId: data['tenantId'],
      type: data['type'],
      keyPrefix: data['keyPrefix'],
      keyHash: data['keyHash'],
      label: data['label'],
      lastUsedAt: null,
      revokedAt: null,
      createdAt: new Date(),
    }));
  });

  it('should create tenant with keys and admin user', async () => {
    const result = await service.onboard({
      name: 'Test Store',
      slug: 'test-store',
      adminEmail: 'admin@test.com',
      adminName: 'Admin User',
    });

    expect(result.tenant.name).toBe('Test Store');
    expect(result.tenant.slug).toBe('test-store');
    expect(result.keys.publishable.key).toMatch(/^pk_[a-f0-9]{64}$/);
    expect(result.keys.secret.key).toMatch(/^sk_[a-f0-9]{64}$/);
    expect(result.admin.email).toBe('admin@test.com');
    expect(result.admin.name).toBe('Admin User');
    expect(result.admin.password).toBeDefined();
    expect(result.embedScript).toContain('data-tenant=');
    expect(result.embedScript).toContain(result.keys.publishable.key);
  });

  it('should auto-generate password when not provided', async () => {
    const result = await service.onboard({
      name: 'Test Store',
      slug: 'test-store',
      adminEmail: 'admin@test.com',
      adminName: 'Admin',
    });

    expect(result.admin.password.length).toBeGreaterThanOrEqual(16);
  });

  it('should use provided password', async () => {
    const result = await service.onboard({
      name: 'Test Store',
      slug: 'test-store',
      adminEmail: 'admin@test.com',
      adminName: 'Admin',
      adminPassword: 'mypassword123',
    });

    expect(result.admin.password).toBe('mypassword123');
  });

  it('should create admin user with owner role', async () => {
    await service.onboard({
      name: 'Test Store',
      slug: 'test-store',
      adminEmail: 'admin@test.com',
      adminName: 'Admin',
    });

    const userCreateCall = mockDb.user.create.mock.calls[0]![0];
    expect(userCreateCall.data.role).toBe('owner');
  });

  it('should fail on duplicate slug', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({ id: 'existing', slug: 'test-store' });

    await expect(
      service.onboard({
        name: 'Test Store',
        slug: 'test-store',
        adminEmail: 'admin@test.com',
        adminName: 'Admin',
      }),
    ).rejects.toThrow('already exists');
  });

  it('should create two API keys (publishable + secret)', async () => {
    await service.onboard({
      name: 'Test Store',
      slug: 'test-store',
      adminEmail: 'admin@test.com',
      adminName: 'Admin',
    });

    expect(mockDb.apiKey.create).toHaveBeenCalledTimes(2);

    const types = mockDb.apiKey.create.mock.calls.map(
      (call: Array<{ data: Record<string, unknown> }>) => call[0]!.data['type'],
    );
    expect(types).toContain('publishable');
    expect(types).toContain('secret');
  });

  it('should include platform and siteUrl when provided', async () => {
    const result = await service.onboard({
      name: 'WooCommerce Store',
      slug: 'woo-store',
      platform: 'WOOCOMMERCE',
      siteUrl: 'https://example.com',
      adminEmail: 'admin@test.com',
      adminName: 'Admin',
    });

    const tenantCreateCall = mockDb.tenant.create.mock.calls[0]![0];
    expect(tenantCreateCall.data.platform).toBe('WOOCOMMERCE');
    expect(tenantCreateCall.data.siteUrl).toBe('https://example.com');
    expect(result.tenant.id).toBeDefined();
  });
});
