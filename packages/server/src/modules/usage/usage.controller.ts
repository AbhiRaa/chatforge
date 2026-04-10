import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { UsageService } from './usage.service.js';

export class UsageController {
  constructor(private readonly usageService: UsageService) {}

  async getUsage(req: Request, res: Response): Promise<void> {
    const tenantId = req.user!.tenantId;
    const daysParam = req.query['days'];
    const days = Math.min(Math.max(typeof daysParam === 'string' ? Number(daysParam) || 30 : 30, 1), 365);

    const [history, realtime] = await Promise.all([
      this.usageService.getUsageHistory(tenantId, days),
      this.usageService.getRealtimeUsage(tenantId),
    ]);

    res.status(HTTP_STATUS.OK).json({
      history,
      today: realtime,
    });
  }
}
