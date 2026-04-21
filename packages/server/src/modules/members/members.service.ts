import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import pino from 'pino';
import { generateId } from '@chatforge/core';
import type { MemberInvite, User, UserRole } from '@prisma/client';

import { getDatabase } from '../../config/database.js';
import { parseEnv } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { sendEmail } from '../../lib/email.js';
import type {
  AcceptInviteInput,
  InvitableRole,
  InviteMemberInput,
} from './members.schema.js';

const logger = pino({ name: 'members-service' });

/** 7-day invite lifetime — matches workspace deletion grace and keeps the copy
 *  story uniform. Tenant admins extend by resending. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const SALT_ROUNDS = 12;

export type ActorRole = 'owner' | 'admin' | 'member' | 'viewer';

export interface InviteSummary {
  id: string;
  email: string;
  role: UserRole;
  invitedBy: {
    id: string;
    name: string;
    email: string;
  };
  expiresAt: Date;
  createdAt: Date;
}

export interface MemberSummary {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: Date;
  isSelf: boolean;
}

export interface ListMembersResult {
  members: MemberSummary[];
  invites: InviteSummary[];
}

export interface AcceptInviteResult {
  user: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
    tenantId: string;
  };
  tenant: {
    id: string;
    name: string;
    slug: string;
  };
}

export class MembersService {
  async invite(params: {
    tenantId: string;
    actor: { id: string; role: ActorRole };
    input: InviteMemberInput;
  }): Promise<InviteSummary> {
    const db = getDatabase();
    const { tenantId, actor, input } = params;

    assertCanInviteRole(actor.role, input.role);

    const tenant = await db.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.deletedAt) {
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }

    const existingUser = await db.user.findUnique({
      where: { email_tenantId: { email: input.email, tenantId } },
    });
    if (existingUser) {
      throw new AppError('That email is already a member of this workspace', 409, 'ALREADY_A_MEMBER');
    }

    const existingInvite = await db.memberInvite.findFirst({
      where: {
        tenantId,
        email: input.email,
        acceptedAt: null,
        revokedAt: null,
      },
    });
    if (existingInvite) {
      throw new AppError(
        'An invite for that email is already pending — revoke it or update the role instead',
        409,
        'INVITE_ALREADY_PENDING',
      );
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const invite = await db.memberInvite.create({
      data: {
        id: generateId(),
        tenantId,
        email: input.email,
        role: input.role,
        invitedById: actor.id,
        tokenHash,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      },
      include: { invitedBy: { select: { id: true, name: true, email: true } } },
    });

    await this.sendInviteEmail({
      invite,
      tenantName: tenant.name,
      rawToken,
      inviterName: invite.invitedBy.name,
    });

    return toInviteSummary(invite);
  }

  async list(tenantId: string, actorUserId: string): Promise<ListMembersResult> {
    const db = getDatabase();

    const [users, invites] = await Promise.all([
      db.user.findMany({
        where: { tenantId },
        orderBy: [{ createdAt: 'asc' }],
      }),
      db.memberInvite.findMany({
        where: { tenantId, acceptedAt: null, revokedAt: null },
        orderBy: { createdAt: 'desc' },
        include: { invitedBy: { select: { id: true, name: true, email: true } } },
      }),
    ]);

    return {
      members: users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        createdAt: u.createdAt,
        isSelf: u.id === actorUserId,
      })),
      invites: invites.map(toInviteSummary),
    };
  }

  async resendInvite(params: {
    tenantId: string;
    actor: { id: string; role: ActorRole };
    inviteId: string;
  }): Promise<InviteSummary> {
    const db = getDatabase();
    const invite = await this.loadPendingInvite(params.tenantId, params.inviteId);
    assertCanInviteRole(params.actor.role, invite.role as InvitableRole);

    const tenant = await db.tenant.findUnique({ where: { id: params.tenantId } });
    if (!tenant) {
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }

    // Rotate the token on resend so any earlier email can't be redeemed from a
    // forwarded copy after the admin explicitly re-invited. Expiry is extended
    // so the 7-day clock starts from the resend.
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const updated = await db.memberInvite.update({
      where: { id: invite.id },
      data: {
        tokenHash,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      },
      include: { invitedBy: { select: { id: true, name: true, email: true } } },
    });

    await this.sendInviteEmail({
      invite: updated,
      tenantName: tenant.name,
      rawToken,
      inviterName: updated.invitedBy.name,
    });

    return toInviteSummary(updated);
  }

  async revokeInvite(params: {
    tenantId: string;
    actor: { id: string; role: ActorRole };
    inviteId: string;
  }): Promise<void> {
    const db = getDatabase();
    const invite = await db.memberInvite.findFirst({
      where: { id: params.inviteId, tenantId: params.tenantId },
    });
    if (!invite) {
      throw new AppError('Invite not found', 404, 'INVITE_NOT_FOUND');
    }
    if (invite.acceptedAt) {
      throw new AppError(
        'That invite has already been accepted — remove the member instead',
        409,
        'INVITE_ALREADY_ACCEPTED',
      );
    }
    if (invite.revokedAt) {
      // Idempotent — already revoked is not an error.
      return;
    }
    assertCanInviteRole(params.actor.role, invite.role as InvitableRole);

    await db.memberInvite.update({
      where: { id: invite.id },
      data: { revokedAt: new Date() },
    });
  }

  async updateInviteRole(params: {
    tenantId: string;
    actor: { id: string; role: ActorRole };
    inviteId: string;
    role: InvitableRole;
  }): Promise<InviteSummary> {
    const db = getDatabase();
    const invite = await this.loadPendingInvite(params.tenantId, params.inviteId);
    // Actor must be able to inviteroles in BOTH the old and new role tiers.
    assertCanInviteRole(params.actor.role, invite.role as InvitableRole);
    assertCanInviteRole(params.actor.role, params.role);

    const updated = await db.memberInvite.update({
      where: { id: invite.id },
      data: { role: params.role },
      include: { invitedBy: { select: { id: true, name: true, email: true } } },
    });

    return toInviteSummary(updated);
  }

  async removeMember(params: {
    tenantId: string;
    actor: { id: string; role: ActorRole };
    userId: string;
  }): Promise<void> {
    const db = getDatabase();
    if (params.actor.id === params.userId) {
      throw new AppError('You cannot remove yourself', 400, 'CANNOT_REMOVE_SELF');
    }

    const target = await db.user.findFirst({
      where: { id: params.userId, tenantId: params.tenantId },
    });
    if (!target) {
      throw new AppError('Member not found', 404, 'MEMBER_NOT_FOUND');
    }

    assertCanActOnMember(params.actor.role, target.role as ActorRole);

    if (target.role === 'owner') {
      const ownerCount = await db.user.count({
        where: { tenantId: params.tenantId, role: 'owner' },
      });
      if (ownerCount <= 1) {
        throw new AppError(
          'Cannot remove the last owner — promote another member first',
          409,
          'LAST_OWNER',
        );
      }
    }

    await db.user.delete({ where: { id: target.id } });
  }

  async updateMemberRole(params: {
    tenantId: string;
    actor: { id: string; role: ActorRole };
    userId: string;
    role: InvitableRole;
  }): Promise<MemberSummary> {
    const db = getDatabase();
    if (params.actor.id === params.userId) {
      throw new AppError('You cannot change your own role', 400, 'CANNOT_CHANGE_OWN_ROLE');
    }

    const target = await db.user.findFirst({
      where: { id: params.userId, tenantId: params.tenantId },
    });
    if (!target) {
      throw new AppError('Member not found', 404, 'MEMBER_NOT_FOUND');
    }

    assertCanActOnMember(params.actor.role, target.role as ActorRole);
    assertCanInviteRole(params.actor.role, params.role);

    // Prevent demoting the last owner — same invariant as removeMember.
    if (target.role === 'owner') {
      const ownerCount = await db.user.count({
        where: { tenantId: params.tenantId, role: 'owner' },
      });
      if (ownerCount <= 1) {
        throw new AppError(
          'Cannot change the role of the last owner — promote another member first',
          409,
          'LAST_OWNER',
        );
      }
    }

    const updated = await db.user.update({
      where: { id: target.id },
      data: { role: params.role },
    });

    return {
      id: updated.id,
      email: updated.email,
      name: updated.name,
      role: updated.role,
      createdAt: updated.createdAt,
      isSelf: false,
    };
  }

  async acceptInvite(input: AcceptInviteInput): Promise<AcceptInviteResult> {
    const db = getDatabase();

    const tokenHash = crypto.createHash('sha256').update(input.token).digest('hex');
    const invite = await db.memberInvite.findUnique({
      where: { tokenHash },
      include: { tenant: true },
    });

    if (!invite || invite.revokedAt || invite.acceptedAt) {
      throw new AppError('Invitation is no longer valid', 400, 'INVALID_INVITE');
    }
    if (invite.expiresAt < new Date()) {
      throw new AppError('Invitation has expired — ask for a new invite', 400, 'INVITE_EXPIRED');
    }
    if (invite.tenant.deletedAt) {
      // Tenant scheduled for deletion — don't leak by 410; 404 matches the
      // active-tenant middleware's response shape so invite acceptance stops
      // cleanly without exposing workspace state.
      throw new AppError('Invitation is no longer valid', 404, 'INVALID_INVITE');
    }

    const existing = await db.user.findUnique({
      where: { email_tenantId: { email: invite.email, tenantId: invite.tenantId } },
    });
    if (existing) {
      // Catches the race where a separate flow (e.g. register endpoint) created
      // the user while the invite was pending. The invite is spent but no new
      // user row is created.
      await db.memberInvite.update({
        where: { id: invite.id },
        data: { acceptedAt: new Date() },
      });
      throw new AppError(
        'An account with this email already exists in this workspace — sign in instead',
        409,
        'ALREADY_A_MEMBER',
      );
    }

    const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);
    const user = await db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          id: generateId(),
          email: invite.email,
          name: input.name,
          password: passwordHash,
          role: invite.role,
          tenantId: invite.tenantId,
        },
      });
      await tx.memberInvite.update({
        where: { id: invite.id },
        data: { acceptedAt: new Date() },
      });
      return created;
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tenantId: user.tenantId,
      },
      tenant: {
        id: invite.tenant.id,
        name: invite.tenant.name,
        slug: invite.tenant.slug,
      },
    };
  }

  private async loadPendingInvite(
    tenantId: string,
    inviteId: string,
  ): Promise<MemberInvite> {
    const db = getDatabase();
    const invite = await db.memberInvite.findFirst({
      where: { id: inviteId, tenantId },
    });
    if (!invite) {
      throw new AppError('Invite not found', 404, 'INVITE_NOT_FOUND');
    }
    if (invite.acceptedAt) {
      throw new AppError(
        'That invite has already been accepted',
        409,
        'INVITE_ALREADY_ACCEPTED',
      );
    }
    if (invite.revokedAt) {
      throw new AppError('That invite has been revoked', 409, 'INVITE_REVOKED');
    }
    return invite;
  }

  private async sendInviteEmail(params: {
    invite: MemberInvite & { invitedBy: Pick<User, 'id' | 'name' | 'email'> };
    tenantName: string;
    rawToken: string;
    inviterName: string;
  }): Promise<void> {
    const env = parseEnv();
    const { invite, tenantName, rawToken, inviterName } = params;

    // Link format per TODO-202 spec: dashboard route /accept-invite?token=xxx.
    // API_BASE_URL doubles as the dashboard origin in the single-origin dev
    // setup; when these are split, swap in a dedicated DASHBOARD_URL env.
    const acceptUrl = `${env.API_BASE_URL}/accept-invite?token=${rawToken}`;
    const expiresInDays = Math.max(
      1,
      Math.round((invite.expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000)),
    );

    try {
      await sendEmail({
        to: invite.email,
        subject: `You've been invited to ${tenantName} on ChatForge`,
        text: [
          `Hi,`,
          ``,
          `${inviterName} invited you to join ${tenantName} on ChatForge as ${describeRole(invite.role)}.`,
          ``,
          `Click the link below to set your password and get started:`,
          ``,
          acceptUrl,
          ``,
          `This invitation expires in ${expiresInDays} day${expiresInDays === 1 ? '' : 's'}.`,
          ``,
          `If you weren't expecting this, you can safely ignore the email.`,
        ].join('\n'),
        html: [
          `<p>Hi,</p>`,
          `<p>${escapeHtml(inviterName)} invited you to join <strong>${escapeHtml(tenantName)}</strong> on ChatForge as <strong>${describeRole(invite.role)}</strong>.</p>`,
          `<p>Click the link below to set your password and get started:</p>`,
          `<p><a href="${acceptUrl}">${acceptUrl}</a></p>`,
          `<p>This invitation expires in ${expiresInDays} day${expiresInDays === 1 ? '' : 's'}.</p>`,
          `<p>If you weren't expecting this, you can safely ignore the email.</p>`,
        ].join('\n'),
      });
    } catch (err) {
      // Emailing the invitee is best-effort. The row is already persisted so
      // the admin can resend from the UI. We log + swallow so the HTTP caller
      // still gets a 201 and can copy the link manually during SMTP outages.
      logger.error({ err, inviteId: invite.id }, 'Failed to send invite email');
    }
  }
}

function toInviteSummary(
  invite: MemberInvite & { invitedBy: Pick<User, 'id' | 'name' | 'email'> },
): InviteSummary {
  return {
    id: invite.id,
    email: invite.email,
    role: invite.role,
    invitedBy: {
      id: invite.invitedBy.id,
      name: invite.invitedBy.name,
      email: invite.invitedBy.email,
    },
    expiresAt: invite.expiresAt,
    createdAt: invite.createdAt,
  };
}

/**
 * Role-hierarchy rule for CREATING an invite (or updating its role).
 *
 * - Owner may assign any invitable role (admin/member/viewer).
 * - Admin may assign only member/viewer — cannot promote another admin.
 * - Viewer/member must never reach this code path (router gate), so treat as
 *   forbidden if they do.
 *
 * Owner tier is never set via invite — owner is minted at tenant onboarding.
 */
function assertCanInviteRole(actorRole: ActorRole, targetRole: InvitableRole): void {
  if (actorRole === 'owner') return;
  if (actorRole === 'admin' && (targetRole === 'member' || targetRole === 'viewer')) return;
  throw new AppError(
    actorRole === 'admin'
      ? 'Admins can only invite or manage members and viewers — ask an owner for admin invites'
      : 'You do not have permission to manage team invites',
    403,
    'FORBIDDEN_ROLE_ASSIGNMENT',
  );
}

/**
 * Role-hierarchy rule for REMOVING or CHANGING an existing member.
 *
 * - Owner may act on anyone (subject to the last-owner invariant).
 * - Admin may act on member/viewer only — not on owner or other admins.
 */
function assertCanActOnMember(actorRole: ActorRole, targetRole: ActorRole): void {
  if (actorRole === 'owner') return;
  if (actorRole === 'admin' && (targetRole === 'member' || targetRole === 'viewer')) return;
  throw new AppError(
    'You do not have permission to manage this member',
    403,
    'FORBIDDEN_MEMBER_ACTION',
  );
}

function describeRole(role: UserRole): string {
  switch (role) {
    case 'owner':
      return 'an owner';
    case 'admin':
      return 'an admin';
    case 'viewer':
      return 'a viewer (read-only)';
    case 'member':
    default:
      return 'a member';
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
