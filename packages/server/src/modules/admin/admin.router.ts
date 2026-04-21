import { Router } from 'express';
import {
  requireAuth,
  requireAdminOrAbove,
  requireOwnerOrAbove,
  requireViewerOrAbove,
  requireActiveTenant,
} from '../../middleware/index.js';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { createSchedulersRouter } from '../schedulers/schedulers.router.js';
import { createBotScheduleRouter } from '../bot-schedule/bot-schedule.router.js';
import { createMembersRouter } from '../members/members.router.js';

export function createAdminRouter(): Router {
  const router = Router();
  const service = new AdminService();
  const controller = new AdminController(service);

  // Read routes under /api/admin/* are viewer-accessible (owner/admin/viewer);
  // every write route explicitly carries requireAdminOrAbove or higher so
  // viewer cannot mutate. Member role is intentionally excluded from admin —
  // it predates the role-hierarchy rework and has no UI surface.
  router.use(requireAuth, requireViewerOrAbove);
  router.use(requireActiveTenant);

  router.use('/schedulers', createSchedulersRouter());
  router.use('/bot-schedule', createBotScheduleRouter());
  router.use('/members', createMembersRouter());

  router.get('/dashboard', (req, res, next) => {
    controller.getDashboardMetrics(req, res).catch(next);
  });

  router.get('/conversations', (req, res, next) => {
    controller.listConversations(req, res).catch(next);
  });

  router.get('/conversations/:id', (req, res, next) => {
    controller.getConversation(req, res).catch(next);
  });

  router.get('/analytics', (req, res, next) => {
    controller.getAnalytics(req, res).catch(next);
  });

  router.get('/widget-config', (req, res, next) => {
    controller.getWidgetConfig(req, res).catch(next);
  });

  router.put('/widget-config', requireOwnerOrAbove, (req, res, next) => {
    controller.updateWidgetConfig(req, res).catch(next);
  });

  router.get('/knowledge', (req, res, next) => {
    controller.getKnowledgeDocuments(req, res).catch(next);
  });

  router.post('/knowledge', requireAdminOrAbove, (req, res, next) => {
    controller.addKnowledgeDocument(req, res).catch(next);
  });

  router.get('/knowledge/:id', (req, res, next) => {
    controller.getKnowledgeDocument(req, res).catch(next);
  });

  router.put('/knowledge/:id', requireAdminOrAbove, (req, res, next) => {
    controller.updateKnowledgeDocument(req, res).catch(next);
  });

  router.delete('/knowledge/:id', requireAdminOrAbove, (req, res, next) => {
    controller.deleteKnowledgeDocument(req, res).catch(next);
  });

  router.get('/integrations', (req, res, next) => {
    controller.getIntegrationStatus(req, res).catch(next);
  });

  router.get('/leads', (req, res, next) => {
    controller.getLeads(req, res).catch(next);
  });

  router.get('/leads/review', (req, res, next) => {
    controller.listLeadsForReview(req, res).catch(next);
  });

  router.patch('/leads/:id/review', requireAdminOrAbove, (req, res, next) => {
    controller.reviewLead(req, res).catch(next);
  });

  router.post('/leads/:id/webhook/retry', requireAdminOrAbove, (req, res, next) => {
    controller.retryLeadWebhook(req, res).catch(next);
  });

  router.get('/lead-mismatches', (req, res, next) => {
    controller.getLeadMismatches(req, res).catch(next);
  });

  return router;
}
