import type { Request, Response } from 'express';
import { TenantService } from './tenant.service.js';
import { CreateTenantSchema, UpdateTenantSchema } from './tenant.schema.js';

export class TenantController {
  constructor(private readonly tenantService: TenantService) {}

  async create(req: Request, res: Response): Promise<void> {
    const input = CreateTenantSchema.parse(req.body);
    await this.tenantService.create(input);
    res.status(201).json({ ok: true });
  }

  async getById(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    await this.tenantService.getById(id);
    res.status(200).json({ ok: true });
  }

  async update(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    const input = UpdateTenantSchema.parse(req.body);
    await this.tenantService.update(id, input);
    res.status(200).json({ ok: true });
  }

  async delete(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    await this.tenantService.delete(id);
    res.status(204).send();
  }
}
