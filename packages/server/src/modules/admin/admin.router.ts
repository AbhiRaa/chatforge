import { Router } from 'express';
import {
  requireAuth,
  requireAdminOrAbove,
  requireMemberOrAbove,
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

  // Role gating under /api/admin/* follows the owner > admin > member > viewer
  // hierarchy (2026-04-22 product decision). Parent gate is
  // requireViewerOrAbove — any authenticated tenant user can read.
  // - Content/config writes (widget, knowledge, lead review, webhook retry)
  //   carry requireMemberOrAbove so member can do day-to-day editing.
  // - Team/API-key/workspace ops stay requireAdminOrAbove or higher and live
  //   on dedicated sub-routers (members, schedulers, onboarding).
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

  router.post('/conversations/export', requireMemberOrAbove, (req, res, next) => {
    controller.exportConversations(req, res).catch(next);
  });

  router.get('/conversations/:id', (req, res, next) => {
    controller.getConversation(req, res).catch(next);
  });

  router.post('/conversations/:id/reply', requireMemberOrAbove, (req, res, next) => {
    controller.replyToConversation(req, res).catch(next);
  });

  router.get('/analytics', (req, res, next) => {
    controller.getAnalytics(req, res).catch(next);
  });

  router.get('/analytics/deltas', (req, res, next) => {
    controller.getAnalyticsDeltas(req, res).catch(next);
  });

  router.get('/widget-config', (req, res, next) => {
    controller.getWidgetConfig(req, res).catch(next);
  });

  router.put('/widget-config', requireMemberOrAbove, (req, res, next) => {
    controller.updateWidgetConfig(req, res).catch(next);
  });

  router.get('/knowledge', (req, res, next) => {
    controller.getKnowledgeDocuments(req, res).catch(next);
  });

  router.get('/knowledge/summary', (req, res, next) => {
    controller.getKnowledgeSummary(req, res).catch(next);
  });

  router.post('/knowledge', requireMemberOrAbove, (req, res, next) => {
    controller.addKnowledgeDocument(req, res).catch(next);
  });

  router.get('/knowledge/:id', (req, res, next) => {
    controller.getKnowledgeDocument(req, res).catch(next);
  });

  router.put('/knowledge/:id', requireMemberOrAbove, (req, res, next) => {
    controller.updateKnowledgeDocument(req, res).catch(next);
  });

  router.delete('/knowledge/:id', requireMemberOrAbove, (req, res, next) => {
    controller.deleteKnowledgeDocument(req, res).catch(next);
  });

  router.get('/integrations', (req, res, next) => {
    controller.getIntegrationStatus(req, res).catch(next);
  });

  router.get('/integrations/webhook-deliveries', (req, res, next) => {
    controller.getWebhookDeliveries(req, res).catch(next);
  });

  // WooCommerce order-status label re-discovery. Admin+ because it touches the
  // WC integration (same gate as credential ops).
  router.post(
    '/integrations/woocommerce/status-labels/refresh',
    requireAdminOrAbove,
    (req, res, next) => {
      controller.refreshWooStatusLabels(req, res).catch(next);
    },
  );

  router.get('/leads', (req, res, next) => {
    controller.getLeads(req, res).catch(next);
  });

  router.post('/leads/export', requireMemberOrAbove, (req, res, next) => {
    controller.exportLeads(req, res).catch(next);
  });

  router.get('/leads/review', (req, res, next) => {
    controller.listLeadsForReview(req, res).catch(next);
  });

  router.patch('/leads/:id/review', requireMemberOrAbove, (req, res, next) => {
    controller.reviewLead(req, res).catch(next);
  });

  router.post('/leads/:id/webhook/retry', requireMemberOrAbove, (req, res, next) => {
    controller.retryLeadWebhook(req, res).catch(next);
  });

  router.get('/lead-mismatches', (req, res, next) => {
    controller.getLeadMismatches(req, res).catch(next);
  });

  // Email delivery surface for the Settings page. GET status is viewer-safe
  // (no secrets returned — just provider selection), POST test-send is
  // admin+ because it actually dispatches mail through Brevo.
  router.get('/email/status', (req, res, next) => {
    controller.getEmailStatus(req, res).catch(next);
  });

  router.post('/email/test', requireAdminOrAbove, (req, res, next) => {
    controller.sendTestEmail(req, res).catch(next);
  });

  return router;
}
