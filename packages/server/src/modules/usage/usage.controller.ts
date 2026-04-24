import type { Request, Response } from 'express';
import pino from 'pino';
import { HTTP_STATUS } from '@chatforge/core';
import { getAuthUser } from '../../lib/request-context.js';
import { UsageService } from './usage.service.js';

const logger = pino({ name: 'usage-controller' });

export class UsageController {
  constructor(private readonly usageService: UsageService) {}

  async getUsage(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const daysParam = req.query['days'];
    const days = Math.min(Math.max(typeof daysParam === 'string' ? Number(daysParam) || 30 : 30, 1), 365);

    // Lazy storage recompute: refreshes today's TenantUsage.totalStorage so
    // the dashboard always shows the current state even on days with no
    // knowledge mutations. Best-effort — failures don't block the response.
    try {
      await this.usageService.recomputeStorage(tenantId);
    } catch (err) {
      logger.warn({ err, tenantId }, 'lazy recomputeStorage failed');
    }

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
