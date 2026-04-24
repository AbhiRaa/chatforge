import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { getAuthUser } from '../../lib/request-context.js';
import { BotScheduleInputSchema } from './bot-schedule.schema.js';
import { BotScheduleService } from './bot-schedule.service.js';

export class BotScheduleController {
  constructor(private readonly service: BotScheduleService) {}

  async get(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const schedule = await this.service.get(tenantId);
    res.status(HTTP_STATUS.OK).json(schedule);
  }

  async upsert(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const input = BotScheduleInputSchema.parse(req.body);
    const schedule = await this.service.upsert(tenantId, input);
    res.status(HTTP_STATUS.OK).json(schedule);
  }
}
