import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { getAuthUser } from '../../lib/request-context.js';
import { SchedulersService } from './schedulers.service.js';

export class SchedulersController {
  constructor(private readonly service: SchedulersService) {}

  async list(req: Request, res: Response): Promise<void> {
    const { tenantId } = getAuthUser(req);
    const result = await this.service.list(tenantId);
    res.status(HTTP_STATUS.OK).json(result);
  }

  async runNow(req: Request, res: Response): Promise<void> {
    const { tenantId } = getAuthUser(req);
    const id = String(req.params['id']);
    const result = await this.service.runNow(id, tenantId);
    res.status(HTTP_STATUS.OK).json(result);
  }

  async retryFailed(req: Request, res: Response): Promise<void> {
    getAuthUser(req);
    const id = String(req.params['id']);
    const result = await this.service.retryFailed(id);
    res.status(HTTP_STATUS.OK).json(result);
  }

  async deadLetters(req: Request, res: Response): Promise<void> {
    const { tenantId } = getAuthUser(req);
    const items = await this.service.listDeadLetters(tenantId);
    res.status(HTTP_STATUS.OK).json({ items });
  }

  async replayDeadLetter(req: Request, res: Response): Promise<void> {
    const { tenantId, userId } = getAuthUser(req);
    const leadId = String(req.params['leadId']);
    await this.service.replayDeadLetter(tenantId, leadId, userId);
    res.status(HTTP_STATUS.OK).json({ ok: true });
  }
}
