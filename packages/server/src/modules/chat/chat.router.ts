import { Router } from 'express';

import { parseEnv } from '../../config/env.js';
import { createEmbeddingProvider } from '../../lib/embedding/index.js';
import { createVectorStore } from '../../lib/vector-store.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';
import { ProductSearchService } from './productSearch.service.js';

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
