import { Router } from 'express';
import { requireOwnerOrAbove } from '../../middleware/index.js';
import { BotScheduleController } from './bot-schedule.controller.js';
import { BotScheduleService } from './bot-schedule.service.js';

export function createBotScheduleRouter(): Router {
  const router = Router();
  const service = new BotScheduleService();
  const controller = new BotScheduleController(service);

  // Read is allowed for admin+; write is owner-only (matches widget-config
  // ownership model — behavior config is a tenant-policy surface).
  router.get('/', (req, res, next) => {
    controller.get(req, res).catch(next);
  });

  router.patch('/', requireOwnerOrAbove, (req, res, next) => {
    controller.upsert(req, res).catch(next);
  });

  return router;
}
