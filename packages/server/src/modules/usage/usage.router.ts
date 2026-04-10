import { Router } from 'express';
import { requireAuth, requireAdminOrAbove } from '../../middleware/index.js';
import { UsageController } from './usage.controller.js';
import { UsageService } from './usage.service.js';

export function createUsageRouter(): Router {
  const router = Router();
  const service = new UsageService();
  const controller = new UsageController(service);

  router.use(requireAuth, requireAdminOrAbove);

  router.get('/', (req, res, next) => {
    controller.getUsage(req, res).catch(next);
  });

  return router;
}
