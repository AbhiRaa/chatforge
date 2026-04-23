import { Router } from 'express';

import { parseEnv } from '../../config/env.js';
import { createEmbeddingProvider } from '../../lib/embedding/index.js';
import { createVectorStore } from '../../lib/vector-store.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';
import { ProductSearchService } from './productSearch.service.js';

/**
 * Builds a standalone GET /:conversationId handler for the persistent SSE
 * channel. Mounted at `/api/chat/stream` in app.ts BEFORE the main chat
 * router so it bypasses the 60/hr rate limiter — a long-lived connection
 * should not count as a rate-limit bucket hit. `resolveTenant` is still
 * applied at the mount point so publishable-key auth (via `?key=` query
 * param for EventSource) enforces tenant scope.
 */
export function createChatStreamRouter(): Router {
  const router = Router();
  const controller = new ChatController(new ChatService());

  router.get('/:conversationId', (req, res, next) => {
    controller.stream(req, res).catch(next);
  });

  return router;
}

export function createChatRouter(): Router {
  const router = Router();

  const env = parseEnv();
  const embeddingProvider = createEmbeddingProvider(
    env.EMBEDDING_PROVIDER,
    env.OPENAI_API_KEY ?? '',
    env.EMBEDDING_MODEL,
  );
  const vectorStore = createVectorStore();

  const chatService = new ChatService();
  const productSearchService = new ProductSearchService(embeddingProvider, vectorStore);

  // Wire up product search into chat service for inline recommendations
  chatService.setProductSearchService(productSearchService);

  const controller = new ChatController(chatService, productSearchService);

  router.post('/messages', (req, res, next) => {
    controller.sendMessage(req, res).catch(next);
  });

  router.post('/messages/:messageId/feedback', (req, res, next) => {
    controller.submitFeedback(req, res).catch(next);
  });

  router.post('/messages/:messageId/form-response', (req, res, next) => {
    controller.submitFormResponse(req, res).catch(next);
  });

  router.post('/leads', (req, res, next) => {
    controller.captureLead(req, res).catch(next);
  });

  router.post('/visit', (req, res, next) => {
    controller.recordVisit(req, res).catch(next);
  });

  router.get('/history', (req, res, next) => {
    controller.getHistory(req, res).catch(next);
  });

  router.post('/search', (req, res, next) => {
    controller.searchProducts(req, res).catch(next);
  });

  router.get('/conversations/:conversationId', (req, res, next) => {
    controller.getConversation(req, res).catch(next);
  });

  router.get('/conversations', (req, res, next) => {
    controller.listConversations(req, res).catch(next);
  });

  return router;
}
