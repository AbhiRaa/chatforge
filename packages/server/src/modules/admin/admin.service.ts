import { getDatabase } from '../../config/database.js';
import { AppError } from '../../lib/errors.js';
import { AnalyticsService } from '../analytics/analytics.service.js';
import { TenantService } from '../tenant/tenant.service.js';
import { LeadService } from '../lead/lead.service.js';
import { computeScore, type LlmConfidence } from '../lead/lead-scorer.js';

export interface LeadReviewCorrections {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  organization?: string | null;
  tags?: string[];
  productInterests?: string[];
}

export type LeadReviewAction = 'approve' | 'edit' | 'reject';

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
      throw new AppError('Conversation not found', 404, 'CONVERSATION_NOT_FOUND');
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

  async listLeadsForReview(
    tenantId: string,
    limit: number = 50,
    offset: number = 0,
  ) {
    const db = getDatabase();
    const cappedLimit = Math.min(Math.max(limit, 1), 200);

    const where = {
      tenantId,
      reviewed: false,
      score: { lt: 40 },
    } as const;

    const [leads, total] = await Promise.all([
      db.lead.findMany({
        where,
        orderBy: { createdAt: 'desc' as const },
        take: cappedLimit,
        skip: offset,
      }),
      db.lead.count({ where }),
    ]);

    return { leads, total };
  }

  async reviewLead(
    tenantId: string,
    leadId: string,
    action: LeadReviewAction,
    userId: string,
    corrections?: LeadReviewCorrections,
  ) {
    const db = getDatabase();
    const existing = await db.lead.findFirst({ where: { id: leadId, tenantId } });
    if (!existing) {
      throw new AppError('Lead not found', 404, 'LEAD_NOT_FOUND');
    }

    const before = {
      name: existing.name,
      email: existing.email,
      phone: existing.phone,
      organization: existing.organization,
      tags: existing.tags,
      productInterests: existing.productInterests,
      type: existing.type,
      priority: existing.priority,
      score: existing.score,
      reviewed: existing.reviewed,
    };

    let updated;
    if (action === 'approve') {
      updated = await db.lead.update({
        where: { id: leadId },
        data: { reviewed: true },
      });
    } else if (action === 'reject') {
      updated = await db.lead.update({
        where: { id: leadId },
        data: { type: 'rejected', reviewed: true },
      });
    } else {
      // 'edit' — apply corrections then recompute score.
      const merged = {
        name: corrections?.name ?? existing.name,
        email: corrections?.email ?? existing.email,
        phone: corrections?.phone ?? existing.phone,
        organization: corrections?.organization ?? existing.organization,
        tags: corrections?.tags ?? existing.tags,
        productInterests: corrections?.productInterests ?? existing.productInterests,
      };

      const breakdown = (existing.scoreBreakdown ?? {}) as Record<string, unknown>;
      const llmConfidence: LlmConfidence =
        breakdown['lowConfidenceMultiplier'] != null ? 'low' : 'high';

      const scoring = computeScore({
        email: merged.email,
        phone: merged.phone,
        name: merged.name,
        organization: merged.organization,
        wcCustomer: existing.type === 'customer',
        bulkInquiry: existing.tags.includes('bulk_inquiry'),
        quantity: null,
        oosWithContact: existing.tags.includes('out_of_stock'),
        productInterestCount: merged.productInterests.length,
        handoffRequested: existing.tags.includes('handoff_requested'),
        exitIntentWithContact: existing.tags.includes('exit_intent'),
        llmConfidence,
        staleAgeDays: 0,
      });

      updated = await db.lead.update({
        where: { id: leadId },
        data: {
          name: merged.name,
          email: merged.email,
          phone: merged.phone,
          organization: merged.organization,
          tags: merged.tags,
          productInterests: merged.productInterests,
          type: scoring.type as string,
          priority: scoring.priority as string,
          score: scoring.score,
          scoreBreakdown: scoring.breakdown as unknown as object,
          reviewed: true,
        },
      });
    }

    const after = {
      name: updated.name,
      email: updated.email,
      phone: updated.phone,
      organization: updated.organization,
      tags: updated.tags,
      productInterests: updated.productInterests,
      type: updated.type,
      priority: updated.priority,
      score: updated.score,
      reviewed: updated.reviewed,
    };

    // Audit log. LeadAuditLog is keyed by conversationId — skip if the lead has
    // no conversation (defensive; most captured leads do).
    if (existing.conversationId) {
      try {
        await db.leadAuditLog.create({
          data: {
            tenantId,
            conversationId: existing.conversationId,
            action: `review_${action}`,
            payload: { before, after, userId, corrections: corrections ?? null } as unknown as object,
          },
        });
      } catch {
        // Audit log failure must not break the review action.
      }
    }

    return updated;
  }

  async listLeadMismatches(params: {
    tenantId: string;
    limit: number;
    offset: number;
    field?: 'email' | 'phone' | 'name';
    since?: Date;
  }) {
    const db = getDatabase();
    const where: {
      tenantId: string;
      field?: string;
      createdAt?: { gte: Date };
    } = { tenantId: params.tenantId };
    if (params.field) where.field = params.field;
    if (params.since) where.createdAt = { gte: params.since };

    const [mismatches, total] = await Promise.all([
      db.leadSignalMismatch.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: params.offset,
        take: params.limit,
      }),
      db.leadSignalMismatch.count({ where }),
    ]);

    return { mismatches, total };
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
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }

    const config = (tenant.config ?? {}) as Record<string, unknown>;
    const wooConfig = (config['woocommerce'] ?? {}) as {
      url?: string;
      consumerKey?: string;
      consumerSecret?: string;
    };
    const wooSiteUrl = wooConfig.url ?? tenant.siteUrl ?? null;

    return {
      platform: tenant.platform,
      siteUrl: wooSiteUrl,
      woocommerce: {
        connected: !!(wooConfig.consumerKey && wooConfig.consumerSecret),
        siteUrl: wooSiteUrl,
      },
    };
  }
}
