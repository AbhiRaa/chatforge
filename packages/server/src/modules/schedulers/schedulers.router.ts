import { Router } from 'express';
import { requireAdminOrAbove } from '../../middleware/index.js';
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

  router.post('/dead-letters/:leadId/replay', requireAdminOrAbove, (req, res, next) => {
    controller.replayDeadLetter(req, res).catch(next);
  });

  router.post('/:id/run', requireAdminOrAbove, (req, res, next) => {
    controller.runNow(req, res).catch(next);
  });

  router.post('/:id/retry-failed', requireAdminOrAbove, (req, res, next) => {
    controller.retryFailed(req, res).catch(next);
  });

  return router;
}
