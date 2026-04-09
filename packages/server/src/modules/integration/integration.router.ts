import { Router } from 'express';

import { IntegrationController } from './integration.controller.js';

export function createIntegrationRouter(): Router {
  const router = Router();
  const controller = new IntegrationController();

  router.post('/sync', (req, res, next) => {
    controller.triggerSync(req, res).catch(next);
  });

  router.get('/jobs', (req, res, next) => {
    controller.getJobs(req, res).catch(next);
  });

  return router;
}
