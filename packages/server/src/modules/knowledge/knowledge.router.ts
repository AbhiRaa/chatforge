import { Router } from 'express';

import { KnowledgeController } from './knowledge.controller.js';
import { KnowledgeService } from './knowledge.service.js';

export function createKnowledgeRouter(): Router {
  const router = Router();
  const service = new KnowledgeService();
  const controller = new KnowledgeController(service);

  router.post('/documents', (req, res, next) => {
    controller.ingest(req, res).catch(next);
  });

  router.get('/search', (req, res, next) => {
    controller.search(req, res).catch(next);
  });

  router.get('/documents', (req, res, next) => {
    controller.listDocuments(req, res).catch(next);
  });

  router.delete('/documents/:documentId', (req, res, next) => {
    controller.deleteDocument(req, res).catch(next);
  });

  return router;
}
