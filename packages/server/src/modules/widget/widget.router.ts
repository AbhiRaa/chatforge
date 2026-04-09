import { Router } from 'express';
import { WidgetController } from './widget.controller.js';

export function createWidgetRouter(): Router {
  const router = Router();
  const controller = new WidgetController();

  router.get('/config', (req, res, next) => {
    controller.getConfig(req, res).catch(next);
  });

  return router;
}
