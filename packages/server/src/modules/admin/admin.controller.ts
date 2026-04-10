import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { getAuthUser } from '../../lib/request-context.js';
import { AdminService } from './admin.service.js';
import { WidgetConfigSchema } from '../tenant/tenant.schema.js';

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
}
