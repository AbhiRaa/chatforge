import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';

import { KnowledgeService } from './knowledge.service.js';
import { IngestDocumentSchema, SearchKnowledgeSchema } from './knowledge.schema.js';

export class KnowledgeController {
  constructor(private readonly knowledgeService: KnowledgeService) {}

  async ingest(req: Request, res: Response): Promise<void> {
    const input = IngestDocumentSchema.parse(req.body);
    const tenantId = res.locals['tenantId'] as string;
    const document = await this.knowledgeService.ingest(tenantId, input);
    res.status(202).json({ data: document });
  }

  async search(req: Request, res: Response): Promise<void> {
    const input = SearchKnowledgeSchema.parse(req.query);
    const tenantId = res.locals['tenantId'] as string;
    const results = await this.knowledgeService.search(tenantId, input);
    res.status(HTTP_STATUS.OK).json({ data: results });
  }

  async deleteDocument(req: Request, res: Response): Promise<void> {
    const tenantId = res.locals['tenantId'] as string;
    const documentId = req.params['documentId'] as string;
    await this.knowledgeService.deleteDocument(tenantId, documentId);
    res.status(HTTP_STATUS.NO_CONTENT).send();
  }

  async listDocuments(_req: Request, res: Response): Promise<void> {
    const tenantId = res.locals['tenantId'] as string;
    const documents = await this.knowledgeService.listDocuments(tenantId);
    res.status(HTTP_STATUS.OK).json({ data: documents });
  }
}
