import crypto from 'node:crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MembersService, INVITE_TTL_MS } from '../members.service.js';

const mockTenant = {
  id: 'tenant-1',
  name: 'Acme',
  slug: 'acme',
  domain: null as string | null,
  platform: 'CUSTOM' as const,
  siteUrl: null,
  apiKey: null,
  apiKeyHash: null,
  config: {},
  settings: {},
  deletedAt: null as Date | null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockInviter = {
  id: 'owner-1',
  name: 'Oona Owner',
  email: 'oona@acme.test',
  password: '',
  role: 'owner' as const,
  tenantId: 'tenant-1',
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockDb = {
  tenant: { findUnique: vi.fn() },
  user: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    count: vi.fn(),
  },
  memberInvite: {
    create: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
  },
  $transaction: vi.fn(),
};

const mockSend = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => mockDb,
}));

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    API_BASE_URL: 'http://localhost:3000',
    EMAIL_FROM_ADDRESS: 'noreply@chatforge.dev',
    EMAIL_DOMAIN: 'mail.chatforge.dev',
  }),
}));

vi.mock('../../email/email.module.js', () => ({
  getEmailProvider: () => ({
    name: 'mock',
    send: (...args: unknown[]) => mockSend(...args),
  }),
}));

describe('MembersService', () => {
  let service: MembersService;

  beforeEach(() => {
    service = new MembersService();
    vi.clearAllMocks();
    mockDb.tenant.findUnique.mockResolvedValue(mockTenant);
    mockDb.user.findUnique.mockResolvedValue(null);
    mockDb.user.findFirst.mockResolvedValue(null);
    mockDb.user.findMany.mockResolvedValue([mockInviter]);
    mockDb.memberInvite.findFirst.mockResolvedValue(null);
    mockDb.memberInvite.findMany.mockResolvedValue([]);
    mockDb.memberInvite.create.mockImplementation(async ({ data, include }) => {
      const row = {
        id: 'invite-1',
        tenantId: data.tenantId,
        email: data.email,
        role: data.role,
        invitedById: data.invitedById,
        tokenHash: data.tokenHash,
        expiresAt: data.expiresAt,
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      if (include?.invitedBy) {
        return {
          ...row,
          invitedBy: { id: mockInviter.id, name: mockInviter.name, email: mockInviter.email },
        };
      }
      return row;
    });
    mockDb.memberInvite.update.mockImplementation(async ({ data, include }) => {
      const row = {
        id: 'invite-1',
        tenantId: 'tenant-1',
        email: 'new@acme.test',
        role: data.role ?? 'member',
        invitedById: mockInviter.id,
        tokenHash: data.tokenHash ?? 'oldhash',
        expiresAt: data.expiresAt ?? new Date(Date.now() + INVITE_TTL_MS),
        acceptedAt: data.acceptedAt ?? null,
        revokedAt: data.revokedAt ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      if (include?.invitedBy) {
        return {
          ...row,
          invitedBy: { id: mockInviter.id, name: mockInviter.name, email: mockInviter.email },
        };
      }
      return row;
    });
    mockDb.user.count.mockResolvedValue(1);
    mockDb.user.delete.mockResolvedValue({});
    mockDb.user.update.mockImplementation(async ({ where, data }) => ({
      id: where.id,
      email: 'user@acme.test',
      name: 'User',
      password: '',
      role: data.role,
      tenantId: 'tenant-1',
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    mockDb.$transaction.mockImplementation(async (fn: (tx: typeof mockDb) => Promise<unknown>) => {
      return fn(mockDb);
    });
    mockSend.mockResolvedValue({ messageId: 'm-1', provider: 'mock' });
  });

  describe('invite', () => {
    it('creates an invite, hashes the token, and sends the email', async () => {
      const invite = await service.invite({
        tenantId: 'tenant-1',
        actor: { id: 'owner-1', role: 'owner' },
        input: { email: 'new@acme.test', role: 'member' },
      });

      expect(invite.email).toBe('new@acme.test');
      expect(invite.role).toBe('member');
      expect(invite.invitedBy.id).toBe(mockInviter.id);

      const created = mockDb.memberInvite.create.mock.calls[0]![0];
      expect(created.data.tokenHash).toMatch(/^[a-f0-9]{64}$/);
      expect(created.data.tokenHash.length).toBe(64); // sha256 hex
      expect(created.data.expiresAt.getTime()).toBeGreaterThan(Date.now());
      expect(mockSend).toHaveBeenCalledTimes(1);
      const email = mockSend.mock.calls[0]![0];
      expect(email.to.email).toBe('new@acme.test');
      // Tenant-branded subject: no ChatForge string, just the tenant name
      expect(email.subject).toBe("You've been invited to Acme");
      expect(email.subject.toLowerCase()).not.toContain('chatforge');
      expect(email.tags).toEqual(['team-invite']);
      // End-user-kind sender: from = <slug>@mail.chatforge.dev, name = tenant.name
      expect(email.from.email).toBe('acme@mail.chatforge.dev');
      expect(email.from.name).toBe('Acme');
      // Raw token, not the hash, is in the accept-invite link
      expect(email.text).toMatch(/accept-invite\?token=[a-f0-9]{64}/);
      expect(email.text).not.toContain(created.data.tokenHash);
      // No ChatForge leak anywhere in the body
      expect(email.text.toLowerCase()).not.toContain('chatforge');
      expect(email.html.toLowerCase()).not.toContain('chatforge');
    });

    it('rejects an admin trying to invite another admin', async () => {
      await expect(
        service.invite({
          tenantId: 'tenant-1',
          actor: { id: 'admin-1', role: 'admin' },
          input: { email: 'new@acme.test', role: 'admin' },
        }),
      ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN_ROLE_ASSIGNMENT' });
      expect(mockDb.memberInvite.create).not.toHaveBeenCalled();
    });

    it('allows an admin to invite a member', async () => {
      const invite = await service.invite({
        tenantId: 'tenant-1',
        actor: { id: 'admin-1', role: 'admin' },
        input: { email: 'new@acme.test', role: 'member' },
      });
      expect(invite.role).toBe('member');
    });

    it('allows an admin to invite a viewer', async () => {
      const invite = await service.invite({
        tenantId: 'tenant-1',
        actor: { id: 'admin-1', role: 'admin' },
        input: { email: 'view@acme.test', role: 'viewer' },
      });
      expect(invite.role).toBe('viewer');
    });

    it('rejects a viewer trying to invite anyone', async () => {
      await expect(
        service.invite({
          tenantId: 'tenant-1',
          actor: { id: 'viewer-1', role: 'viewer' },
          input: { email: 'new@acme.test', role: 'member' },
        }),
      ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN_ROLE_ASSIGNMENT' });
    });

    it('rejects a member trying to invite anyone', async () => {
      await expect(
        service.invite({
          tenantId: 'tenant-1',
          actor: { id: 'member-1', role: 'member' },
          input: { email: 'new@acme.test', role: 'viewer' },
        }),
      ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN_ROLE_ASSIGNMENT' });
    });

    it('returns 409 when the email is already a member', async () => {
      mockDb.user.findUnique.mockResolvedValue({ ...mockInviter, id: 'u-2', email: 'new@acme.test' });
      await expect(
        service.invite({
          tenantId: 'tenant-1',
          actor: { id: 'owner-1', role: 'owner' },
          input: { email: 'new@acme.test', role: 'member' },
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'ALREADY_A_MEMBER' });
    });

    it('returns 409 when there is already a pending invite for the email', async () => {
      mockDb.memberInvite.findFirst.mockResolvedValue({
        id: 'invite-old',
        tenantId: 'tenant-1',
        email: 'new@acme.test',
        role: 'member',
        invitedById: 'owner-1',
        tokenHash: 'abc',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await expect(
        service.invite({
          tenantId: 'tenant-1',
          actor: { id: 'owner-1', role: 'owner' },
          input: { email: 'new@acme.test', role: 'member' },
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'INVITE_ALREADY_PENDING' });
    });

    it('returns 404 when the tenant is soft-deleted', async () => {
      mockDb.tenant.findUnique.mockResolvedValue({ ...mockTenant, deletedAt: new Date() });
      await expect(
        service.invite({
          tenantId: 'tenant-1',
          actor: { id: 'owner-1', role: 'owner' },
          input: { email: 'new@acme.test', role: 'member' },
        }),
      ).rejects.toMatchObject({ statusCode: 404, code: 'TENANT_NOT_FOUND' });
    });

    it('swallows email-send failures so the invite still persists', async () => {
      mockSend.mockRejectedValue(new Error('provider down'));
      const invite = await service.invite({
        tenantId: 'tenant-1',
        actor: { id: 'owner-1', role: 'owner' },
        input: { email: 'new@acme.test', role: 'member' },
      });
      expect(invite.id).toBe('invite-1');
      expect(mockDb.memberInvite.create).toHaveBeenCalled();
    });
  });

  describe('resendInvite', () => {
    it('rotates the token and extends the expiry', async () => {
      mockDb.memberInvite.findFirst.mockResolvedValue({
        id: 'invite-1',
        tenantId: 'tenant-1',
        email: 'new@acme.test',
        role: 'member',
        invitedById: 'owner-1',
        tokenHash: 'oldhash',
        expiresAt: new Date(Date.now() + 60_000),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await service.resendInvite({
        tenantId: 'tenant-1',
        actor: { id: 'owner-1', role: 'owner' },
        inviteId: 'invite-1',
      });
      const updateCall = mockDb.memberInvite.update.mock.calls[0]![0];
      expect(updateCall.data.tokenHash).not.toBe('oldhash');
      expect(updateCall.data.tokenHash).toMatch(/^[a-f0-9]{64}$/);
      expect(updateCall.data.expiresAt.getTime()).toBeGreaterThan(Date.now() + INVITE_TTL_MS - 2000);
      expect(mockSend).toHaveBeenCalled();
    });

    it('blocks resend of an already-accepted invite', async () => {
      mockDb.memberInvite.findFirst.mockResolvedValue({
        id: 'invite-1',
        tenantId: 'tenant-1',
        email: 'new@acme.test',
        role: 'member',
        invitedById: 'owner-1',
        tokenHash: 'oldhash',
        expiresAt: new Date(Date.now() + 60_000),
        acceptedAt: new Date(),
        revokedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await expect(
        service.resendInvite({
          tenantId: 'tenant-1',
          actor: { id: 'owner-1', role: 'owner' },
          inviteId: 'invite-1',
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'INVITE_ALREADY_ACCEPTED' });
    });
  });

  describe('revokeInvite', () => {
    it('marks the invite as revoked', async () => {
      mockDb.memberInvite.findFirst.mockResolvedValue({
        id: 'invite-1',
        tenantId: 'tenant-1',
        email: 'new@acme.test',
        role: 'member',
        invitedById: 'owner-1',
        tokenHash: 'h',
        expiresAt: new Date(Date.now() + 60_000),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await service.revokeInvite({
        tenantId: 'tenant-1',
        actor: { id: 'owner-1', role: 'owner' },
        inviteId: 'invite-1',
      });
      const updateCall = mockDb.memberInvite.update.mock.calls[0]![0];
      expect(updateCall.data.revokedAt).toBeInstanceOf(Date);
    });

    it('409s when trying to revoke an accepted invite', async () => {
      mockDb.memberInvite.findFirst.mockResolvedValue({
        id: 'invite-1',
        tenantId: 'tenant-1',
        email: 'new@acme.test',
        role: 'member',
        invitedById: 'owner-1',
        tokenHash: 'h',
        expiresAt: new Date(Date.now() + 60_000),
        acceptedAt: new Date(),
        revokedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await expect(
        service.revokeInvite({
          tenantId: 'tenant-1',
          actor: { id: 'owner-1', role: 'owner' },
          inviteId: 'invite-1',
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'INVITE_ALREADY_ACCEPTED' });
    });

    it('is idempotent when revoking an already-revoked invite', async () => {
      mockDb.memberInvite.findFirst.mockResolvedValue({
        id: 'invite-1',
        tenantId: 'tenant-1',
        email: 'new@acme.test',
        role: 'member',
        invitedById: 'owner-1',
        tokenHash: 'h',
        expiresAt: new Date(Date.now() + 60_000),
        acceptedAt: null,
        revokedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await expect(
        service.revokeInvite({
          tenantId: 'tenant-1',
          actor: { id: 'owner-1', role: 'owner' },
          inviteId: 'invite-1',
        }),
      ).resolves.toBeUndefined();
      expect(mockDb.memberInvite.update).not.toHaveBeenCalled();
    });
  });

  describe('updateInviteRole', () => {
    it('allows owner to promote an admin invite to member', async () => {
      mockDb.memberInvite.findFirst.mockResolvedValue({
        id: 'invite-1',
        tenantId: 'tenant-1',
        email: 'new@acme.test',
        role: 'admin',
        invitedById: 'owner-1',
        tokenHash: 'h',
        expiresAt: new Date(Date.now() + 60_000),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const result = await service.updateInviteRole({
        tenantId: 'tenant-1',
        actor: { id: 'owner-1', role: 'owner' },
        inviteId: 'invite-1',
        role: 'member',
      });
      expect(result.role).toBe('member');
    });

    it('blocks an admin from updating an admin invite to anything', async () => {
      mockDb.memberInvite.findFirst.mockResolvedValue({
        id: 'invite-1',
        tenantId: 'tenant-1',
        email: 'new@acme.test',
        role: 'admin',
        invitedById: 'owner-1',
        tokenHash: 'h',
        expiresAt: new Date(Date.now() + 60_000),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await expect(
        service.updateInviteRole({
          tenantId: 'tenant-1',
          actor: { id: 'admin-1', role: 'admin' },
          inviteId: 'invite-1',
          role: 'member',
        }),
      ).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  describe('removeMember', () => {
    it('rejects self-removal', async () => {
      await expect(
        service.removeMember({
          tenantId: 'tenant-1',
          actor: { id: 'user-1', role: 'owner' },
          userId: 'user-1',
        }),
      ).rejects.toMatchObject({ statusCode: 400, code: 'CANNOT_REMOVE_SELF' });
    });

    it('rejects admin removing another admin', async () => {
      mockDb.user.findFirst.mockResolvedValue({ ...mockInviter, id: 'admin-2', role: 'admin' });
      await expect(
        service.removeMember({
          tenantId: 'tenant-1',
          actor: { id: 'admin-1', role: 'admin' },
          userId: 'admin-2',
        }),
      ).rejects.toMatchObject({ statusCode: 403 });
    });

    it('blocks removing the last owner', async () => {
      mockDb.user.findFirst.mockResolvedValue({ ...mockInviter, id: 'owner-2', role: 'owner' });
      mockDb.user.count.mockResolvedValue(1);
      await expect(
        service.removeMember({
          tenantId: 'tenant-1',
          actor: { id: 'owner-1', role: 'owner' },
          userId: 'owner-2',
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'LAST_OWNER' });
    });

    it('allows owner to remove a non-last owner', async () => {
      mockDb.user.findFirst.mockResolvedValue({ ...mockInviter, id: 'owner-2', role: 'owner' });
      mockDb.user.count.mockResolvedValue(2);
      await service.removeMember({
        tenantId: 'tenant-1',
        actor: { id: 'owner-1', role: 'owner' },
        userId: 'owner-2',
      });
      expect(mockDb.user.delete).toHaveBeenCalledWith({ where: { id: 'owner-2' } });
    });
  });

  describe('updateMemberRole', () => {
    it('rejects self-role-change', async () => {
      await expect(
        service.updateMemberRole({
          tenantId: 'tenant-1',
          actor: { id: 'user-1', role: 'owner' },
          userId: 'user-1',
          role: 'admin',
        }),
      ).rejects.toMatchObject({ statusCode: 400, code: 'CANNOT_CHANGE_OWN_ROLE' });
    });

    it('rejects admin trying to demote an admin', async () => {
      mockDb.user.findFirst.mockResolvedValue({ ...mockInviter, id: 'admin-2', role: 'admin' });
      await expect(
        service.updateMemberRole({
          tenantId: 'tenant-1',
          actor: { id: 'admin-1', role: 'admin' },
          userId: 'admin-2',
          role: 'member',
        }),
      ).rejects.toMatchObject({ statusCode: 403 });
    });

    it('allows admin to promote a member to viewer (demote)', async () => {
      mockDb.user.findFirst.mockResolvedValue({ ...mockInviter, id: 'member-1', role: 'member' });
      const result = await service.updateMemberRole({
        tenantId: 'tenant-1',
        actor: { id: 'admin-1', role: 'admin' },
        userId: 'member-1',
        role: 'viewer',
      });
      expect(result.role).toBe('viewer');
    });

    it('blocks demoting the last owner', async () => {
      mockDb.user.findFirst.mockResolvedValue({ ...mockInviter, id: 'owner-2', role: 'owner' });
      mockDb.user.count.mockResolvedValue(1);
      await expect(
        service.updateMemberRole({
          tenantId: 'tenant-1',
          actor: { id: 'owner-1', role: 'owner' },
          userId: 'owner-2',
          role: 'admin',
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'LAST_OWNER' });
    });
  });

  describe('acceptInvite', () => {
    const RAW_TOKEN = 'a'.repeat(64);
    const TOKEN_HASH = crypto.createHash('sha256').update(RAW_TOKEN).digest('hex');

    const pendingInvite = {
      id: 'invite-1',
      tenantId: 'tenant-1',
      email: 'new@acme.test',
      role: 'member' as const,
      invitedById: 'owner-1',
      tokenHash: TOKEN_HASH,
      expiresAt: new Date(Date.now() + 60_000),
      acceptedAt: null,
      revokedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      tenant: { ...mockTenant },
    };

    it('creates the user and marks the invite accepted', async () => {
      mockDb.memberInvite.findUnique.mockResolvedValue(pendingInvite);
      mockDb.user.findUnique.mockResolvedValue(null);
      mockDb.user.create.mockImplementation(async ({ data }: { data: { id: string; email: string; name: string; role: string; tenantId: string } }) => ({
        id: data.id,
        email: data.email,
        name: data.name,
        password: '',
        role: data.role,
        tenantId: data.tenantId,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const result = await service.acceptInvite({
        token: RAW_TOKEN,
        name: 'Newly Member',
        password: 'AValidPassword123!',
      });

      expect(result.user.email).toBe('new@acme.test');
      expect(result.user.role).toBe('member');
      expect(result.tenant.slug).toBe('acme');
      expect(mockDb.$transaction).toHaveBeenCalled();
    });

    it('rejects an unknown token', async () => {
      mockDb.memberInvite.findUnique.mockResolvedValue(null);
      await expect(
        service.acceptInvite({ token: 'nope', name: 'X', password: 'AValidPassword123!' }),
      ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_INVITE' });
    });

    it('rejects an expired invite', async () => {
      mockDb.memberInvite.findUnique.mockResolvedValue({
        ...pendingInvite,
        expiresAt: new Date(Date.now() - 60_000),
      });
      await expect(
        service.acceptInvite({ token: RAW_TOKEN, name: 'X', password: 'AValidPassword123!' }),
      ).rejects.toMatchObject({ statusCode: 400, code: 'INVITE_EXPIRED' });
    });

    it('rejects an accepted invite', async () => {
      mockDb.memberInvite.findUnique.mockResolvedValue({
        ...pendingInvite,
        acceptedAt: new Date(),
      });
      await expect(
        service.acceptInvite({ token: RAW_TOKEN, name: 'X', password: 'AValidPassword123!' }),
      ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_INVITE' });
    });

    it('returns 404 when the tenant is soft-deleted during the grace period', async () => {
      mockDb.memberInvite.findUnique.mockResolvedValue({
        ...pendingInvite,
        tenant: { ...mockTenant, deletedAt: new Date() },
      });
      await expect(
        service.acceptInvite({ token: RAW_TOKEN, name: 'X', password: 'AValidPassword123!' }),
      ).rejects.toMatchObject({ statusCode: 404, code: 'INVALID_INVITE' });
    });

    it('409s and marks the invite accepted when a user already exists for the email', async () => {
      mockDb.memberInvite.findUnique.mockResolvedValue(pendingInvite);
      mockDb.user.findUnique.mockResolvedValue({ ...mockInviter, id: 'existing', email: 'new@acme.test' });
      await expect(
        service.acceptInvite({ token: RAW_TOKEN, name: 'X', password: 'AValidPassword123!' }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'ALREADY_A_MEMBER' });
      expect(mockDb.memberInvite.update).toHaveBeenCalledWith({
        where: { id: 'invite-1' },
        data: { acceptedAt: expect.any(Date) },
      });
    });
  });

  describe('list', () => {
    it('returns active members alongside pending invites', async () => {
      mockDb.user.findMany.mockResolvedValue([
        { ...mockInviter, id: 'owner-1' },
        { ...mockInviter, id: 'member-1', email: 'm@acme.test', role: 'member' as const },
      ]);
      mockDb.memberInvite.findMany.mockResolvedValue([
        {
          id: 'invite-1',
          tenantId: 'tenant-1',
          email: 'pending@acme.test',
          role: 'viewer' as const,
          invitedById: 'owner-1',
          tokenHash: 'h',
          expiresAt: new Date(Date.now() + 60_000),
          acceptedAt: null,
          revokedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          invitedBy: { id: mockInviter.id, name: mockInviter.name, email: mockInviter.email },
        },
      ]);

      const result = await service.list('tenant-1', 'owner-1');
      expect(result.members).toHaveLength(2);
      expect(result.members[0]!.isSelf).toBe(true);
      expect(result.members[1]!.isSelf).toBe(false);
      expect(result.invites).toHaveLength(1);
      expect(result.invites[0]!.email).toBe('pending@acme.test');
    });
  });
});
