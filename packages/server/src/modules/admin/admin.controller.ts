import type { Request, Response } from 'express';
import { z } from 'zod';
import { HTTP_STATUS } from '@chatforge/core';
import { getAuthUser } from '../../lib/request-context.js';
import { AdminService } from './admin.service.js';
import { WidgetConfigSchema } from '../tenant/tenant.schema.js';

const LeadMismatchesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  field: z.enum(['email', 'phone', 'name']).optional(),
  since: z.coerce.date().optional(),
});

const LeadReviewQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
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
    const pageParam = req.query['page'];
    const limitParam = req.query['limit'];
    const searchParam = req.query['search'];
    const page = typeof pageParam === 'string' ? Number(pageParam) : 1;
    const limit = typeof limitParam === 'string' ? Number(limitParam) : 20;
    const search = typeof searchParam === 'string' ? searchParam : undefined;

    const result = await this.adminService.listConversations(tenantId, { page, limit, search });
    res.status(HTTP_STATUS.OK).json(result);
  }

  async getConversation(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const conversationId = String(req.params['id']);

    const conversation = await this.adminService.getConversation(tenantId, conversationId);
    res.status(HTTP_STATUS.OK).json(conversation);
  }

  async getAnalytics(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const daysParam = req.query['days'];
    const days = Math.min(Math.max(typeof daysParam === 'string' ? Number(daysParam) || 30 : 30, 1), 365);

    const data = await this.adminService.getAnalyticsData(tenantId, days);
    res.status(HTTP_STATUS.OK).json(data);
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

  async getIntegrationStatus(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const status = await this.adminService.getIntegrationStatus(tenantId);
    res.status(HTTP_STATUS.OK).json(status);
  }

  async getLeads(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const limitParam = req.query['limit'];
    const offsetParam = req.query['offset'];
    const limit = typeof limitParam === 'string' ? Number(limitParam) : 50;
    const offset = typeof offsetParam === 'string' ? Number(offsetParam) : 0;

    const result = await this.adminService.getLeads(tenantId, limit, offset);
    res.status(HTTP_STATUS.OK).json(result);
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
}
