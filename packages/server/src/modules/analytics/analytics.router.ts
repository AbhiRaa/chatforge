import { Router } from 'express';
import { resolveTenant, requireAuth, requireViewerOrAbove } from '../../middleware/index.js';
import { AnalyticsController } from './analytics.controller.js';
import { AnalyticsService } from './analytics.service.js';

export function createAnalyticsRouter(): Router {
  const router = Router();
  const service = new AnalyticsService();
  const controller = new AnalyticsController(service);

  router.post('/events', resolveTenant, (req, res, next) => {
    controller.track(req, res).catch(next);
  });

  router.get('/', requireAuth, requireViewerOrAbove, (req, res, next) => {
    controller.query(req, res).catch(next);
  });

  return router;
}
