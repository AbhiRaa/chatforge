import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { getAuthUser } from '../../lib/request-context.js';
import { TenantService } from './tenant.service.js';
import { CreateTenantSchema, UpdateTenantSchema } from './tenant.schema.js';

export class TenantController {
  constructor(private readonly tenantService: TenantService) {}

  async create(req: Request, res: Response): Promise<void> {
    const input = CreateTenantSchema.parse(req.body);
    const tenant = await this.tenantService.create(input);
    res.status(HTTP_STATUS.CREATED).json(tenant);
  }

  async getById(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    if (id !== getAuthUser(req).tenantId) {
      res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Access denied' });
      return;
    }
    const tenant = await this.tenantService.getById(id);
    res.status(HTTP_STATUS.OK).json(tenant);
  }

  async list(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const tenant = await this.tenantService.getById(tenantId);
    res.status(HTTP_STATUS.OK).json(tenant ? [tenant] : []);
  }

  async update(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    if (id !== getAuthUser(req).tenantId) {
      res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Access denied' });
      return;
    }
    const input = UpdateTenantSchema.parse(req.body);
    const tenant = await this.tenantService.update(id, input);
    res.status(HTTP_STATUS.OK).json(tenant);
  }

  /**
   * Soft-delete. Sets deletedAt, starts the 7-day grace period, invalidates
   * non-owner sessions, emails owners. Owner role is enforced at the route
   * layer (requireOwnerOrAbove). Tenant-match is enforced here so a route
   * owner can't scope-escalate into another tenant's URL.
   */
  async delete(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    const auth = getAuthUser(req);
    if (id !== auth.tenantId) {
      res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Access denied' });
      return;
    }
    if (auth.role !== 'owner') {
      res
        .status(HTTP_STATUS.FORBIDDEN)
        .json({ error: 'Only the tenant owner can delete the workspace' });
      return;
    }
    const result = await this.tenantService.softDelete(id, auth.userId);
    res.status(HTTP_STATUS.OK).json({
      id: result.id,
      deletedAt: result.deletedAt.toISOString(),
      purgeAt: result.purgeAt.toISOString(),
    });
  }

  async restore(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    const auth = getAuthUser(req);
    if (id !== auth.tenantId) {
      res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Access denied' });
      return;
    }
    if (auth.role !== 'owner') {
      res
        .status(HTTP_STATUS.FORBIDDEN)
        .json({ error: 'Only the tenant owner can restore the workspace' });
      return;
    }
    await this.tenantService.restore(id);
    res.status(HTTP_STATUS.OK).json({ id, deletedAt: null });
  }

  async deletionStatus(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    if (id !== getAuthUser(req).tenantId) {
      res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Access denied' });
      return;
    }
    const status = await this.tenantService.getDeletionStatus(id);
    res.status(HTTP_STATUS.OK).json(
      status
        ? {
            deletedAt: status.deletedAt.toISOString(),
            purgeAt: status.purgeAt.toISOString(),
          }
        : { deletedAt: null, purgeAt: null },
    );
  }
}
