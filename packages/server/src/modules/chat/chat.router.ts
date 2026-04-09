import { Router } from 'express';

import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';

export function createChatRouter(): Router {
  const router = Router();
  const service = new ChatService();
  const controller = new ChatController(service);

  router.post('/messages', (req, res, next) => {
    controller.sendMessage(req, res).catch(next);
  });

  router.get('/conversations/:conversationId', (req, res, next) => {
    controller.getConversation(req, res).catch(next);
  });

  router.get('/conversations', (req, res, next) => {
    controller.listConversations(req, res).catch(next);
  });

  return router;
}
