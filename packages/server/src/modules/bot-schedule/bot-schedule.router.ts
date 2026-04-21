import { Router } from 'express';
import { requireMemberOrAbove } from '../../middleware/index.js';
import { BotScheduleController } from './bot-schedule.controller.js';
import { BotScheduleService } from './bot-schedule.service.js';

export function createBotScheduleRouter(): Router {
  const router = Router();
  const service = new BotScheduleService();
  const controller = new BotScheduleController(service);

  // Read is allowed via the parent gate (viewer+). Write is member+ — bot
  // hours are day-to-day content/config, not a workspace-ownership surface
  // (2026-04-22 role-model decision).
  router.get('/', (req, res, next) => {
    controller.get(req, res).catch(next);
  });

  router.patch('/', requireMemberOrAbove, (req, res, next) => {
    controller.upsert(req, res).catch(next);
  });

  return router;
}
