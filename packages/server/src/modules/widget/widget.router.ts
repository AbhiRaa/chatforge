import { Router } from 'express';
import { WidgetController } from './widget.controller.js';
import { WidgetService } from './widget.service.js';

export function createWidgetRouter(): Router {
  const router = Router();
  const widgetService = new WidgetService();
  const controller = new WidgetController(widgetService);

  router.get('/config', (req, res, next) => {
    controller.getConfig(req, res).catch(next);
  });

  return router;
}
