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

  async delete(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    if (id !== getAuthUser(req).tenantId) {
      res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Access denied' });
      return;
    }
    await this.tenantService.delete(id);
    res.status(HTTP_STATUS.NO_CONTENT).send();
  }
}
