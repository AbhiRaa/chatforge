import { getDatabase } from '../../config/database.js';
import { AnalyticsService } from '../analytics/analytics.service.js';
import { TenantService } from '../tenant/tenant.service.js';
import { LeadService } from '../lead/lead.service.js';

export interface ConversationListItem {
  id: string;
  visitorId: string;
  startedAt: Date;
  endedAt: Date | null;
  messageCount: number;
  lastMessage: string | null;
}

export interface ConversationDetail {
  id: string;
  visitorId: string;
  startedAt: Date;
  endedAt: Date | null;
  metadata: unknown;
  messages: Array<{
    id: string;
    role: string;
    content: string;
    createdAt: Date;
    metadata: unknown;
  }>;
}

export class AdminService {
  private readonly analyticsService = new AnalyticsService();
  private readonly tenantService = new TenantService();
  private readonly leadService = new LeadService();

  async getDashboardMetrics(tenantId: string) {
    return this.analyticsService.getDashboardMetrics(tenantId);
  }

  async listConversations(
    tenantId: string,
    options: { page?: number; limit?: number; search?: string },
  ): Promise<{ conversations: ConversationListItem[]; total: number }> {
    const db = getDatabase();
    const page = options.page ?? 1;
    const limit = options.limit ?? 20;
    const skip = (page - 1) * limit;

    const where = options.search
      ? { tenantId, visitorId: { contains: options.search } }
      : { tenantId };

    const [conversations, total] = await Promise.all([
      db.conversation.findMany({
        where,
        orderBy: { startedAt: 'desc' as const },
        skip,
        take: limit,
        include: {
          messages: {
            orderBy: { createdAt: 'desc' as const },
            take: 1,
            select: { content: true },
          },
          _count: { select: { messages: true } },
        },
      }),
      db.conversation.count({ where }),
    ]);

    return {
      conversations: conversations.map((c: typeof conversations[number]) => ({
        id: c.id,
        visitorId: c.visitorId,
        startedAt: c.startedAt,
        endedAt: c.endedAt,
        messageCount: c._count.messages,
        lastMessage: c.messages[0]?.content ?? null,
      })),
      total,
    };
  }

  async getConversation(tenantId: string, conversationId: string): Promise<ConversationDetail> {
    const db = getDatabase();

    const conversation = await db.conversation.findFirst({
      where: { id: conversationId, tenantId },
      include: {
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (!conversation) {
      const error = new Error('Conversation not found');
      (error as Error & { statusCode?: number }).statusCode = 404;
      throw error;
    }

    return {
      id: conversation.id,
      visitorId: conversation.visitorId,
      startedAt: conversation.startedAt,
      endedAt: conversation.endedAt,
      metadata: conversation.metadata,
      messages: conversation.messages.map((m: typeof conversation.messages[number]) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        createdAt: m.createdAt,
        metadata: m.metadata,
      })),
    };
  }

  async getAnalyticsData(tenantId: string, days: number = 30) {
    const [chatsOverTime, popularQuestions, busiestHours, dailyAggregates] = await Promise.all([
      this.analyticsService.getChatsOverTime(tenantId, days),
      this.analyticsService.getPopularQuestions(tenantId),
      this.analyticsService.getBusiestHours(tenantId),
      this.analyticsService.getDailyAggregates(tenantId, days),
    ]);

    return { chatsOverTime, popularQuestions, busiestHours, dailyAggregates };
  }

  async getLeads(tenantId: string, limit: number = 50, offset: number = 0) {
    return this.leadService.list(tenantId, limit, offset);
  }

  async getWidgetConfig(tenantId: string) {
    return this.tenantService.getWidgetConfig(tenantId);
  }

  async updateWidgetConfig(tenantId: string, config: Record<string, unknown>) {
    return this.tenantService.updateWidgetConfig(tenantId, config);
  }

  async getKnowledgeDocuments(tenantId: string) {
    const db = getDatabase();
    return db.knowledgeDocument.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        type: true,
        title: true,
        status: true,
        chunkCount: true,
        sourceUrl: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async getIntegrationStatus(tenantId: string) {
    const db = getDatabase();
    const tenant = await db.tenant.findUnique({ where: { id: tenantId } });

    if (!tenant) {
      const error = new Error('Tenant not found');
      (error as Error & { statusCode?: number }).statusCode = 404;
      throw error;
    }

    const settings = tenant.settings as Record<string, unknown>;

    return {
      platform: tenant.platform,
      siteUrl: tenant.siteUrl,
      woocommerce: {
        connected: !!settings['woocommerceConsumerKey'],
        siteUrl: tenant.siteUrl,
      },
    };
  }
}
