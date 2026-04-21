import { Router } from 'express';

import {
  requireAuth,
  requireAdminOrAbove,
  requireViewerOrAbove,
} from '../../middleware/index.js';
import { IntegrationController } from './integration.controller.js';

export function createIntegrationRouter(): Router {
  const router = Router();
  const controller = new IntegrationController();

  router.post('/test-connection', requireAuth, requireAdminOrAbove, (req, res, next) => {
    controller.testConnection(req, res).catch(next);
  });

  router.post('/sync', requireAuth, requireAdminOrAbove, (req, res, next) => {
    controller.triggerSync(req, res).catch(next);
  });

  router.post('/content-sync', requireAuth, requireAdminOrAbove, (req, res, next) => {
    controller.triggerContentSync(req, res).catch(next);
  });

  router.get('/jobs', requireAuth, requireViewerOrAbove, (req, res, next) => {
    controller.getJobs(req, res).catch(next);
  });

  return router;
}
