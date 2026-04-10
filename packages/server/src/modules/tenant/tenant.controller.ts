import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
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
    const tenant = await this.tenantService.getById(id);
    res.status(HTTP_STATUS.OK).json(tenant);
  }

  async list(_req: Request, res: Response): Promise<void> {
    const tenants = await this.tenantService.list();
    res.status(HTTP_STATUS.OK).json(tenants);
  }

  async update(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    const input = UpdateTenantSchema.parse(req.body);
    const tenant = await this.tenantService.update(id, input);
    res.status(HTTP_STATUS.OK).json(tenant);
  }

  async delete(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    await this.tenantService.delete(id);
    res.status(HTTP_STATUS.NO_CONTENT).send();
  }
}
