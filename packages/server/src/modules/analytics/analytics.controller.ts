import type { Request, Response } from 'express';
import { AnalyticsService } from './analytics.service.js';
import { TrackEventSchema, GetAnalyticsSchema } from './analytics.schema.js';

export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  async track(req: Request, res: Response): Promise<void> {
    const input = TrackEventSchema.parse(req.body);
    const tenantId = String(req.params['tenantId']);
    await this.analyticsService.track(tenantId, input);
    res.status(201).json({ ok: true });
  }

  async query(req: Request, res: Response): Promise<void> {
    const input = GetAnalyticsSchema.parse(req.query);
    const tenantId = String(req.params['tenantId']);
    await this.analyticsService.query(tenantId, input);
    res.status(200).json({ ok: true });
  }
}
