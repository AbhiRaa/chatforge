import type { IngestDocumentInput, SearchKnowledgeInput } from './knowledge.schema.js';

export class KnowledgeService {
  async ingest(_tenantId: string, _input: IngestDocumentInput): Promise<void> {
    // TODO: implement RAG pipeline
    throw new Error('Not implemented');
  }

  async search(_tenantId: string, _input: SearchKnowledgeInput): Promise<void> {
    // TODO: implement vector search
    throw new Error('Not implemented');
  }

  async deleteDocument(_tenantId: string, _documentId: string): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }

  async listDocuments(_tenantId: string): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }
}
