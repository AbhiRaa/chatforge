import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { WidgetService } from './widget.service.js';

export class WidgetController {
  constructor(private readonly widgetService: WidgetService) {}

  async getConfig(req: Request, res: Response): Promise<void> {
    const apiKey = req.query['key'];

    if (!apiKey || typeof apiKey !== 'string') {
      res.status(HTTP_STATUS.BAD_REQUEST).json({ error: 'API key required (key query param)' });
      return;
    }

    const config = await this.widgetService.getConfigByApiKey(apiKey);

    // short cache + revalidation so dashboard saves are picked up on next page load
    res.setHeader('Cache-Control', 'public, max-age=10, must-revalidate');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.status(HTTP_STATUS.OK).json(config);
  }
}
