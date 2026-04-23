import crypto from 'node:crypto';
import { getDatabase } from '../../config/database.js';
import { AppError } from '../../lib/errors.js';
import { originMatches } from '../api-key/origin-matcher.js';

export interface WidgetConfigResponse {
  tenantName: string;
  botName: string;
  /**
   * Display name shown on human-reply message bubbles (TODO-220). Falls
   * back to `${tenantName} team` on the widget when unset, so tenants
   * don't have to touch config for the feature to work.
   */
  supportTeamName?: string;
  headerTitle?: string;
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
  darkMode?: 'auto' | 'light' | 'dark';
  showPoweredBy?: boolean;
  handoff?: {
    enabled: boolean;
    whatsappNumber?: string;
    message?: string;
    buttonText?: string;
  };
}

export class WidgetService {
  async getConfigByApiKey(
    apiKey: string,
    origin?: string,
  ): Promise<WidgetConfigResponse> {
    const prisma = getDatabase();
    const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');

    // Try new ApiKey table first
    let tenant: Record<string, unknown> | null = null;

    const apiKeyRecord = await prisma.apiKey.findUnique({
      where: { keyHash },
      include: { tenant: true },
    });

    if (apiKeyRecord && !apiKeyRecord.revokedAt) {
      // Expiry + origin enforcement. Returning AppError gives the controller a
      // shaped error code the widget embed can surface distinctly from a
      // generic 404.
      if (apiKeyRecord.expiresAt && apiKeyRecord.expiresAt.getTime() <= Date.now()) {
        throw new AppError('API key expired', 401, 'API_KEY_EXPIRED');
      }
      if (
        apiKeyRecord.type === 'publishable' &&
        apiKeyRecord.allowedOrigins.length > 0 &&
        !originMatches(origin, apiKeyRecord.allowedOrigins)
      ) {
        throw new AppError(
          'Origin not allowed for this API key',
          401,
          'ORIGIN_NOT_ALLOWED',
        );
      }
      tenant = apiKeyRecord.tenant as unknown as Record<string, unknown>;
    } else {
      // Fall back to legacy Tenant.apiKey
      tenant = await prisma.tenant.findUnique({ where: { apiKey } }) as unknown as Record<string, unknown> | null;
    }

    if (!tenant) {
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }

    // Soft-deleted tenants are invisible to visitors. Same 404 shape as
    // "tenant not found" — widget embed falls back to its "chat unavailable"
    // state and no tenant data leaks.
    if (tenant['deletedAt']) {
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }

    const config = (tenant['config'] ?? {}) as Record<string, unknown>;
    const theme = (config['theme'] ?? {}) as Record<string, string | undefined>;

    const response: WidgetConfigResponse = {
      tenantName: (config['companyName'] as string) ?? (tenant['name'] as string),
      botName: (config['botName'] as string) ?? (tenant['name'] as string),
      theme: {
        primaryColor: theme['primaryColor'] ?? '#009688',
        secondaryColor: theme['secondaryColor'] ?? '#f5f7fa',
        fontFamily: theme['fontFamily'] ?? 'inherit',
        borderRadius: theme['borderRadius'] ?? '14px',
      },
      avatar: config['avatar'] as string | undefined,
      welcomeMessage: (config['welcomeMessage'] as string) ?? 'Hi! How can I help you today?',
      quickActions: (config['quickActions'] as string[]) ?? [],
      showPoweredBy: (config['showPoweredBy'] as boolean | undefined) ?? false,
    };

    const headerTitle = config['headerTitle'];
    if (typeof headerTitle === 'string' && headerTitle.length > 0) {
      response.headerTitle = headerTitle;
    }

    const supportTeamName = config['supportTeamName'];
    if (typeof supportTeamName === 'string' && supportTeamName.length > 0) {
      response.supportTeamName = supportTeamName;
    }

    const handoff = config['handoff'] as
      | {
          enabled?: boolean;
          whatsappNumber?: string;
          message?: string;
          buttonText?: string;
        }
      | undefined;
    const legacyHandoffContact = config['handoffContact'] as string | undefined;
    const handoffNumber = handoff?.whatsappNumber ?? legacyHandoffContact;
    if (handoffNumber && handoff?.enabled !== false) {
      response.handoff = {
        enabled: true,
        whatsappNumber: handoffNumber,
        message: handoff?.message,
        buttonText: handoff?.buttonText,
      };
    }

    const proactive = config['proactiveTrigger'] as
      | { message: string; delayMs: number }
      | undefined;
    if (proactive?.message) {
      response.proactiveTrigger = proactive;
    }

    const dm = config['darkMode'];
    if (dm === 'auto' || dm === 'light' || dm === 'dark') {
      response.darkMode = dm;
    }

    return response;
  }
}
