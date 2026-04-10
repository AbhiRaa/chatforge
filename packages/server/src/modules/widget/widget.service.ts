import crypto from 'node:crypto';
import { getDatabase } from '../../config/database.js';
import { AppError } from '../../lib/errors.js';

export interface WidgetConfigResponse {
  tenantName: string;
  botName: string;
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

export class WidgetService {
  async getConfigByApiKey(apiKey: string): Promise<WidgetConfigResponse> {
    const prisma = getDatabase();
    const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');

    // Try new ApiKey table first
    let tenant: Record<string, unknown> | null = null;

    const apiKeyRecord = await prisma.apiKey.findUnique({
      where: { keyHash },
      include: { tenant: true },
    });

    if (apiKeyRecord && !apiKeyRecord.revokedAt) {
      tenant = apiKeyRecord.tenant as unknown as Record<string, unknown>;
    } else {
      // Fall back to legacy Tenant.apiKey
      tenant = await prisma.tenant.findUnique({ where: { apiKey } }) as unknown as Record<string, unknown> | null;
    }

    if (!tenant) {
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }

    const config = (tenant['config'] ?? {}) as Record<string, unknown>;
    const settings = (tenant['settings'] ?? {}) as Record<string, unknown>;
    const colors = (config['colors'] ?? {}) as Record<string, string>;
    const widget = (settings['widget'] ?? {}) as Record<string, unknown>;

    const response: WidgetConfigResponse = {
      tenantName: (config['companyName'] as string) ?? (tenant['name'] as string),
      botName: (config['botName'] as string) ?? (tenant['name'] as string),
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

    return response;
  }
}
