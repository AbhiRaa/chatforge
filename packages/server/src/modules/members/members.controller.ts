import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { getAuthUser } from '../../lib/request-context.js';
import { AuthService } from '../auth/auth.service.js';
import { MembersService, type ActorRole } from './members.service.js';
import {
  AcceptInviteSchema,
  InviteMemberSchema,
  UpdateInviteSchema,
  UpdateMemberSchema,
} from './members.schema.js';

export class MembersController {
  private readonly authService = new AuthService();

  constructor(private readonly service: MembersService) {}

  async invite(req: Request, res: Response): Promise<void> {
    const actor = getAuthUser(req);
    const input = InviteMemberSchema.parse(req.body);
    const invite = await this.service.invite({
      tenantId: actor.tenantId,
      actor: { id: actor.userId, role: actor.role as ActorRole },
      input,
    });
    res.status(HTTP_STATUS.CREATED).json(invite);
  }

  async list(req: Request, res: Response): Promise<void> {
    const actor = getAuthUser(req);
    const result = await this.service.list(actor.tenantId, actor.userId);
    res.status(HTTP_STATUS.OK).json(result);
  }

  async resendInvite(req: Request, res: Response): Promise<void> {
    const actor = getAuthUser(req);
    const invite = await this.service.resendInvite({
      tenantId: actor.tenantId,
      actor: { id: actor.userId, role: actor.role as ActorRole },
      inviteId: String(req.params.id ?? ''),
    });
    res.status(HTTP_STATUS.OK).json(invite);
  }

  async revokeInvite(req: Request, res: Response): Promise<void> {
    const actor = getAuthUser(req);
    await this.service.revokeInvite({
      tenantId: actor.tenantId,
      actor: { id: actor.userId, role: actor.role as ActorRole },
      inviteId: String(req.params.id ?? ''),
    });
    res.status(HTTP_STATUS.NO_CONTENT).send();
  }

  async updateInvite(req: Request, res: Response): Promise<void> {
    const actor = getAuthUser(req);
    const input = UpdateInviteSchema.parse(req.body);
    const invite = await this.service.updateInviteRole({
      tenantId: actor.tenantId,
      actor: { id: actor.userId, role: actor.role as ActorRole },
      inviteId: String(req.params.id ?? ''),
      role: input.role,
    });
    res.status(HTTP_STATUS.OK).json(invite);
  }

  async removeMember(req: Request, res: Response): Promise<void> {
    const actor = getAuthUser(req);
    await this.service.removeMember({
      tenantId: actor.tenantId,
      actor: { id: actor.userId, role: actor.role as ActorRole },
      userId: String(req.params.userId ?? ''),
    });
    res.status(HTTP_STATUS.NO_CONTENT).send();
  }

  async updateMember(req: Request, res: Response): Promise<void> {
    const actor = getAuthUser(req);
    const input = UpdateMemberSchema.parse(req.body);
    const member = await this.service.updateMemberRole({
      tenantId: actor.tenantId,
      actor: { id: actor.userId, role: actor.role as ActorRole },
      userId: String(req.params.userId ?? ''),
      role: input.role,
    });
    res.status(HTTP_STATUS.OK).json(member);
  }

  async acceptInvite(req: Request, res: Response): Promise<void> {
    const input = AcceptInviteSchema.parse(req.body);
    const result = await this.service.acceptInvite(input);
    // Auto-login the newly created user so the dashboard can transition
    // straight into the authenticated shell — no separate login round-trip
    // using a password the invitee just set.
    const tokens = await this.authService.issueTokensForUser(result.user);
    res.status(HTTP_STATUS.OK).json({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: tokens.user,
      tenant: result.tenant,
    });
  }
}
