import type { Request, Response } from 'express';
import pino from 'pino';
import { z } from 'zod';
import { HTTP_STATUS } from '@chatforge/core';
import { getDatabase } from '../../config/database.js';
import { parseEnv } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { getAuthUser } from '../../lib/request-context.js';
import { getEmailProvider } from '../email/email.module.js';
import { resolveEmailConfig } from '../email/resolve-email-config.js';
import { passwordResetTemplate } from '../email/templates/index.js';
import { AdminService } from './admin.service.js';
import { WidgetConfigSchema } from '../tenant/tenant.schema.js';
import {
  IngestDocumentSchema,
  UpdateDocumentSchema,
} from '../knowledge/knowledge.schema.js';

const emailLogger = pino({ name: 'admin-email' });

const ListConversationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().min(1).optional(),
  status: z.enum(['active', 'ended']).optional(),
  handoff: z
    .union([z.literal('true'), z.literal('false'), z.boolean()])
    .transform((v) => v === true || v === 'true')
    .optional(),
  hasLead: z
    .union([z.literal('true'), z.literal('false'), z.boolean()])
    .transform((v) => v === true || v === 'true')
    .optional(),
});

const LeadMismatchesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  field: z.enum(['email', 'phone', 'name']).optional(),
  since: z.coerce.date().optional(),
});

const BooleanFromQuery = z
  .union([z.literal('true'), z.literal('false'), z.boolean()])
  .transform((v) => v === true || v === 'true');

const ListLeadsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  type: z.enum(['warm', 'contact', 'customer', 'b2b', 'rejected']).optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
  minScore: z.coerce.number().int().min(0).max(100).optional(),
  reviewed: BooleanFromQuery.optional(),
  webhookStatus: z
    .enum(['none', 'queued', 'delivered', 'failed_retrying', 'dead'])
    .optional(),
  search: z.string().trim().min(1).optional(),
  sort: z.enum(['score', 'recent']).optional(),
  sortBy: z.enum(['score', 'createdAt', 'name']).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
});

const LeadReviewQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const ExportConversationsSchema = z.object({
  format: z.enum(['csv', 'json', 'jsonl']),
  range: z.enum(['7d', '30d', '90d', 'all', 'custom']),
  customFrom: z.string().optional(),
  customTo: z.string().optional(),
  include: z.object({
    messages: z.boolean(),
    visitor: z.boolean(),
    leadScores: z.boolean(),
    feedback: z.boolean(),
  }),
  filters: z
    .object({
      search: z.string().optional(),
      status: z.enum(['active', 'ended']).optional(),
      handoff: z.boolean().optional(),
      hasLead: z.boolean().optional(),
    })
    .optional(),
  ids: z.array(z.string().uuid()).max(10_000).optional(),
});

const ExportLeadsSchema = z.object({
  format: z.enum(['csv', 'json', 'jsonl']),
  range: z.enum(['7d', '30d', '90d', 'all', 'custom']),
  customFrom: z.string().optional(),
  customTo: z.string().optional(),
  include: z.object({
    contact: z.boolean(),
    interests: z.boolean(),
    signals: z.boolean(),
    scoreBreakdown: z.boolean(),
  }),
  filters: z
    .object({
      search: z.string().optional(),
      type: z.enum(['warm', 'contact', 'customer', 'b2b', 'rejected']).optional(),
      priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
      minScore: z.number().int().min(0).max(100).optional(),
      reviewed: z.boolean().optional(),
      webhookStatus: z
        .enum(['none', 'queued', 'delivered', 'failed_retrying', 'dead'])
        .optional(),
    })
    .optional(),
  ids: z.array(z.string().uuid()).max(10_000).optional(),
});

const ReplyConversationSchema = z.object({
  content: z.string().trim().min(1).max(4000),
});

const ReviewLeadSchema = z.object({
  action: z.enum(['approve', 'edit', 'reject']),
  corrections: z
    .object({
      name: z.string().nullable().optional(),
      email: z.string().email().nullable().optional(),
      phone: z.string().nullable().optional(),
      organization: z.string().nullable().optional(),
      tags: z.array(z.string()).optional(),
      productInterests: z.array(z.string()).optional(),
    })
    .optional(),
});

export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  async getDashboardMetrics(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const metrics = await this.adminService.getDashboardMetrics(tenantId);
    res.status(HTTP_STATUS.OK).json(metrics);
  }

  async listConversations(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const parsed = ListConversationsQuerySchema.parse(req.query);
    const result = await this.adminService.listConversations(tenantId, {
      page: parsed.page,
      limit: parsed.limit,
      ...(parsed.search ? { search: parsed.search } : {}),
      ...(parsed.status ? { status: parsed.status } : {}),
      ...(parsed.handoff !== undefined ? { handoff: parsed.handoff } : {}),
      ...(parsed.hasLead !== undefined ? { hasLead: parsed.hasLead } : {}),
    });
    res.status(HTTP_STATUS.OK).json(result);
  }

  async getConversation(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const conversationId = String(req.params['id']);

    const conversation = await this.adminService.getConversation(tenantId, conversationId);
    res.status(HTTP_STATUS.OK).json(conversation);
  }

  /**
   * Sync conversation export. Streams the serialized body straight to the
   * response with an `attachment; filename=…` Content-Disposition so the
   * browser triggers a download. TODO-246 Commit 6. Async+email path is a
   * follow-up once tenant sizes warrant it.
   */
  async exportConversations(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const payload = ExportConversationsSchema.parse(req.body);

    const result = await this.adminService.exportConversations(tenantId, payload);

    res.setHeader('Content-Type', result.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.filename}"`,
    );
    res.setHeader('X-Row-Count', String(result.rowCount));
    res.status(HTTP_STATUS.OK).send(result.body);
  }

  /**
   * Persist an agent reply to a conversation + fan out via the persistent
   * SSE broker. TODO-220 Commit 9.
   */
  async replyToConversation(req: Request, res: Response): Promise<void> {
    const user = getAuthUser(req);
    const conversationId = String(req.params['id']);
    const { content } = ReplyConversationSchema.parse(req.body);

    const result = await this.adminService.replyToConversation({
      tenantId: user.tenantId,
      conversationId,
      userId: user.userId,
      content,
    });

    res.status(HTTP_STATUS.OK).json({
      messageId: result.messageId,
      agentTakenOverAt: result.agentTakenOverAt.toISOString(),
    });
  }

  async getAnalytics(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const daysParam = req.query['days'];
    const days = Math.min(Math.max(typeof daysParam === 'string' ? Number(daysParam) || 30 : 30, 1), 365);

    const data = await this.adminService.getAnalyticsData(tenantId, days);
    res.status(HTTP_STATUS.OK).json(data);
  }

  async getAnalyticsDeltas(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const parsed = z
      .object({ days: z.coerce.number().int().min(1).max(90).default(7) })
      .parse(req.query);
    const deltas = await this.adminService.getAnalyticsDeltas(tenantId, parsed.days);
    res.status(HTTP_STATUS.OK).json(deltas);
  }

  async getWidgetConfig(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const config = await this.adminService.getWidgetConfig(tenantId);
    res.status(HTTP_STATUS.OK).json(config);
  }

  async updateWidgetConfig(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const input = WidgetConfigSchema.parse(req.body);
    const tenant = await this.adminService.updateWidgetConfig(tenantId, input);
    res.status(HTTP_STATUS.OK).json(tenant.config);
  }

  async getKnowledgeDocuments(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const documents = await this.adminService.getKnowledgeDocuments(tenantId);
    res.status(HTTP_STATUS.OK).json(documents);
  }

  async getKnowledgeSummary(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const summary = await this.adminService.getKnowledgeSummary(tenantId);
    res.status(HTTP_STATUS.OK).json(summary);
  }

  async addKnowledgeDocument(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const input = IngestDocumentSchema.parse(req.body);
    const document = await this.adminService.addKnowledgeDocument(tenantId, input);
    res.status(HTTP_STATUS.CREATED).json(document);
  }

  async deleteKnowledgeDocument(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const documentId = String(req.params['id']);
    await this.adminService.deleteKnowledgeDocument(tenantId, documentId);
    res.status(HTTP_STATUS.NO_CONTENT).send();
  }

  async getKnowledgeDocument(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const documentId = String(req.params['id']);
    const result = await this.adminService.getKnowledgeDocumentWithChunks(
      tenantId,
      documentId,
    );
    res.status(HTTP_STATUS.OK).json(result);
  }

  async updateKnowledgeDocument(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const documentId = String(req.params['id']);
    const input = UpdateDocumentSchema.parse(req.body);
    const document = await this.adminService.updateKnowledgeDocument(
      tenantId,
      documentId,
      input,
    );
    res.status(HTTP_STATUS.OK).json(document);
  }

  async getIntegrationStatus(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const status = await this.adminService.getIntegrationStatus(tenantId);
    res.status(HTTP_STATUS.OK).json(status);
  }

  async refreshWooStatusLabels(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const result = await this.adminService.refreshWooStatusLabels(tenantId);
    res.status(HTTP_STATUS.OK).json(result);
  }

  async getWebhookDeliveries(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const hoursParam = req.query['hours'];
    const hours =
      typeof hoursParam === 'string' ? Number(hoursParam) || 24 : 24;
    const result = await this.adminService.getWebhookDeliveries(tenantId, hours);
    res.status(HTTP_STATUS.OK).json(result);
  }

  async getLeads(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const parsed = ListLeadsQuerySchema.parse(req.query);
    const result = await this.adminService.getLeads(tenantId, {
      page: parsed.page,
      limit: parsed.limit,
      ...(parsed.type ? { type: parsed.type } : {}),
      ...(parsed.priority ? { priority: parsed.priority } : {}),
      ...(parsed.minScore !== undefined ? { minScore: parsed.minScore } : {}),
      ...(parsed.reviewed !== undefined ? { reviewed: parsed.reviewed } : {}),
      ...(parsed.webhookStatus ? { webhookStatus: parsed.webhookStatus } : {}),
      ...(parsed.search ? { search: parsed.search } : {}),
      ...(parsed.sort ? { sort: parsed.sort } : {}),
      ...(parsed.sortBy ? { sortBy: parsed.sortBy } : {}),
      ...(parsed.sortOrder ? { sortOrder: parsed.sortOrder } : {}),
    });
    res.status(HTTP_STATUS.OK).json(result);
  }

  /**
   * Sync leads export. Same download contract as exportConversations —
   * body streams as the requested format with a `Content-Disposition:
   * attachment; filename=…` header.
   */
  async exportLeads(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const payload = ExportLeadsSchema.parse(req.body);

    const result = await this.adminService.exportLeads(tenantId, payload);

    res.setHeader('Content-Type', result.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.filename}"`,
    );
    res.setHeader('X-Row-Count', String(result.rowCount));
    res.status(HTTP_STATUS.OK).send(result.body);
  }

  async retryLeadWebhook(req: Request, res: Response): Promise<void> {
    const user = getAuthUser(req);
    const leadId = String(req.params['id']);
    const updated = await this.adminService.retryLeadWebhook(
      user.tenantId,
      leadId,
      user.userId,
    );
    res.status(HTTP_STATUS.OK).json(updated);
  }

  async listLeadsForReview(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const parsed = LeadReviewQuerySchema.parse(req.query);
    const result = await this.adminService.listLeadsForReview(
      tenantId,
      parsed.limit,
      parsed.offset,
    );
    res.status(HTTP_STATUS.OK).json(result);
  }

  async reviewLead(req: Request, res: Response): Promise<void> {
    const user = getAuthUser(req);
    const leadId = String(req.params['id']);
    const parsed = ReviewLeadSchema.parse(req.body);
    const updated = await this.adminService.reviewLead(
      user.tenantId,
      leadId,
      parsed.action,
      user.userId,
      parsed.corrections,
    );
    res.status(HTTP_STATUS.OK).json(updated);
  }

  async getLeadMismatches(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const parsed = LeadMismatchesQuerySchema.parse(req.query);

    const result = await this.adminService.listLeadMismatches({
      tenantId,
      limit: parsed.limit,
      offset: parsed.offset,
      ...(parsed.field ? { field: parsed.field } : {}),
      ...(parsed.since ? { since: parsed.since } : {}),
    });
    res.status(HTTP_STATUS.OK).json(result);
  }

  /**
   * Surface the resolved email delivery state so the dashboard Settings page
   * can show "Configured via Brevo" / "Log-only in dev" banners. No secrets
   * are returned — only the provider name + whether BREVO_API_KEY is set.
   */
  async getEmailStatus(_req: Request, res: Response): Promise<void> {
    const env = parseEnv();
    const provider = getEmailProvider();
    res.status(HTTP_STATUS.OK).json({
      provider: provider.name,
      brevoConfigured: Boolean(env.BREVO_API_KEY),
      smtpConfigured: Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS),
      fromAddress: env.EMAIL_FROM_ADDRESS,
      emailDomain: env.EMAIL_DOMAIN,
    });
  }

  /**
   * Send a password-reset-style test email to the acting admin's own address.
   * Verifies end-to-end delivery through the resolved provider. Rate-limited
   * by the global admin rate limiter; no extra throttle here.
   */
  async sendTestEmail(req: Request, res: Response): Promise<void> {
    const authUser = getAuthUser(req);
    const db = getDatabase();

    const [tenant, user] = await Promise.all([
      db.tenant.findUnique({ where: { id: authUser.tenantId } }),
      db.user.findUnique({ where: { id: authUser.userId } }),
    ]);
    if (!tenant) throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');

    const vars = {
      userName: user.name,
      // Synthetic link — this is a test send, not a real reset token.
      resetLink: `${parseEnv().API_BASE_URL}/reset-password?token=TEST-ONLY`,
    };
    const sender = resolveEmailConfig(tenant, 'admin');

    try {
      const result = await getEmailProvider().send({
        to: { email: user.email, name: user.name },
        from: sender.from,
        subject: `[Test] ${passwordResetTemplate.subject(vars)}`,
        text: `This is a test email from the ChatForge Settings page.\n\n${passwordResetTemplate.text(vars)}`,
        html: `<p><em>This is a test email from the ChatForge Settings page.</em></p>\n${passwordResetTemplate.html(vars)}`,
        tags: ['test-email'],
      });
      emailLogger.info(
        { userId: user.id, tenantId: tenant.id, provider: result.provider },
        'admin.email.test.dispatched',
      );
      res.status(HTTP_STATUS.OK).json({
        ok: true,
        provider: result.provider,
        messageId: result.messageId,
        to: user.email,
      });
    } catch (err) {
      emailLogger.error({ err, userId: user.id, tenantId: tenant.id }, 'admin.email.test.failed');
      const message =
        err instanceof Error ? err.message : 'Test email delivery failed';
      throw new AppError(
        `Test email failed: ${message}`,
        502,
        'EMAIL_TEST_SEND_FAILED',
      );
    }
  }
}
