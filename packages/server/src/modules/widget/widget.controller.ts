import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { getDatabase } from '../../config/database.js';

interface WidgetConfigResponse {
  tenantName: string;
  theme: {
    primaryColor: string;
    secondaryColor: string;
    fontFamily: string;
    borderRadius: string;
  };
  avatar?: string;
  welcomeMessage: string;
  quickActions: string[];
  proactiveTrigger?: {
    message: string;
    delayMs: number;
  };
}

export class WidgetController {
  async getConfig(req: Request, res: Response): Promise<void> {
    const apiKey = req.query['key'];

    if (!apiKey || typeof apiKey !== 'string') {
      res.status(HTTP_STATUS.BAD_REQUEST).json({ error: 'API key required (key query param)' });
      return;
    }

    const prisma = getDatabase();
    const tenant = await prisma.tenant.findUnique({ where: { apiKey } });

    if (!tenant) {
      res.status(HTTP_STATUS.NOT_FOUND).json({ error: 'Tenant not found' });
      return;
    }

    const config = (tenant.config ?? {}) as Record<string, unknown>;
    const settings = (tenant.settings ?? {}) as Record<string, unknown>;
    const colors = (config['colors'] ?? {}) as Record<string, string>;
    const widget = (settings['widget'] ?? {}) as Record<string, unknown>;

    const response: WidgetConfigResponse = {
      tenantName: tenant.name,
      theme: {
        primaryColor: colors['primary'] ?? '#009688',
        secondaryColor: colors['secondary'] ?? '#f5f7fa',
        fontFamily: (widget['fontFamily'] as string) ?? 'inherit',
        borderRadius: (widget['borderRadius'] as string) ?? '14px',
      },
      avatar: config['avatar'] as string | undefined,
      welcomeMessage: (config['welcomeMessage'] as string) ?? 'Hi! How can I help you today?',
      quickActions: (widget['quickActions'] as string[]) ?? [],
    };

    const proactive = widget['proactiveTrigger'] as
      | { message: string; delayMs: number }
      | undefined;
    if (proactive?.message) {
      response.proactiveTrigger = proactive;
    }

    // cache for 5 minutes — config rarely changes
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.status(HTTP_STATUS.OK).json(response);
  }
}
