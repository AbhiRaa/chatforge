import type { Request, Response } from 'express';
import { KnowledgeService } from './knowledge.service.js';
import { IngestDocumentSchema, SearchKnowledgeSchema } from './knowledge.schema.js';

export class KnowledgeController {
  constructor(private readonly knowledgeService: KnowledgeService) {}

  async ingest(req: Request, res: Response): Promise<void> {
    const input = IngestDocumentSchema.parse(req.body);
    const tenantId = String(req.params['tenantId']);
    await this.knowledgeService.ingest(tenantId, input);
    res.status(202).json({ ok: true });
  }

  async search(req: Request, res: Response): Promise<void> {
    const input = SearchKnowledgeSchema.parse(req.query);
    const tenantId = String(req.params['tenantId']);
    await this.knowledgeService.search(tenantId, input);
    res.status(200).json({ ok: true });
  }

  async deleteDocument(req: Request, res: Response): Promise<void> {
    const tenantId = String(req.params['tenantId']);
    const documentId = String(req.params['documentId']);
    await this.knowledgeService.deleteDocument(tenantId, documentId);
    res.status(204).send();
  }

  async listDocuments(req: Request, res: Response): Promise<void> {
    const tenantId = String(req.params['tenantId']);
    await this.knowledgeService.listDocuments(tenantId);
    res.status(200).json({ ok: true });
  }
}
