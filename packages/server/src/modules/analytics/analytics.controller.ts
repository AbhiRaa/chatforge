import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { getAuthUser, getTenantId } from '../../lib/request-context.js';
import { AnalyticsService } from './analytics.service.js';
import { TrackEventSchema, GetAnalyticsSchema } from './analytics.schema.js';

export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  async track(req: Request, res: Response): Promise<void> {
    const input = TrackEventSchema.parse(req.body);
    const tenantId = getTenantId(res);
    await this.analyticsService.track(tenantId, input);
    res.status(HTTP_STATUS.CREATED).json({ ok: true });
  }

  async query(req: Request, res: Response): Promise<void> {
    const input = GetAnalyticsSchema.parse(req.query);
    const tenantId = getAuthUser(req).tenantId;
    const result = await this.analyticsService.query(tenantId, input);
    res.status(HTTP_STATUS.OK).json(result);
  }
}
