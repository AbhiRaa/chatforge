import { Router } from 'express';
import { requireAdminOrAbove, requireMemberOrAbove } from '../../middleware/index.js';
import { SchedulersController } from './schedulers.controller.js';
import { SchedulersService } from './schedulers.service.js';

export function createSchedulersRouter(): Router {
  const router = Router();
  const controller = new SchedulersController(new SchedulersService());

  router.get('/', (req, res, next) => {
    controller.list(req, res).catch(next);
  });

  router.get('/dead-letters', (req, res, next) => {
    controller.deadLetters(req, res).catch(next);
  });

  // Dead-letter replay is lead-specific operational work (same tier as the
  // per-lead webhook-retry endpoint), so member+ can trigger it.
  router.post('/dead-letters/:leadId/replay', requireMemberOrAbove, (req, res, next) => {
    controller.replayDeadLetter(req, res).catch(next);
  });

  // Manual job kicks and batch retry-failed are infrastructure operations
  // over all BullMQ jobs (product sync, analytics aggregation, etc.) — admin+.
  router.post('/:id/run', requireAdminOrAbove, (req, res, next) => {
    controller.runNow(req, res).catch(next);
  });

  router.post('/:id/retry-failed', requireAdminOrAbove, (req, res, next) => {
    controller.retryFailed(req, res).catch(next);
  });

  return router;
}
