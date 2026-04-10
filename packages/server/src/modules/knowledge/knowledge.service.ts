import { generateId } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { parseEnv } from '../../config/env.js';
import {
  createEmbeddingProvider,
  chunkText,
  createVectorStore,
  type EmbeddingProvider,
  type VectorStore,
  type VectorSearchResult,
} from '../../lib/index.js';
import type { IngestDocumentInput, SearchKnowledgeInput } from './knowledge.schema.js';

export interface SearchResult {
  score: number;
  content: string;
  metadata: Record<string, unknown>;
}

export interface BuildContextResult {
  context: string;
  sources: VectorSearchResult[];
}

export class KnowledgeService {
  private readonly embeddingProvider: EmbeddingProvider;
  private readonly vectorStore: VectorStore;

  constructor() {
    const env = parseEnv();
    this.embeddingProvider = createEmbeddingProvider(
      env.EMBEDDING_PROVIDER,
      env.OPENAI_API_KEY ?? '',
      env.EMBEDDING_MODEL,
    );
    this.vectorStore = createVectorStore();
  }

  async ingest(tenantId: string, input: IngestDocumentInput) {
    const db = getDatabase();

    const document = await db.knowledgeDocument.create({
      data: {
        id: generateId(),
        tenantId,
        type: input.type,
        sourceId: input.sourceId,
        title: input.title,
        content: input.content,
        sourceUrl: input.sourceUrl,
        metadata: input.metadata as import('@prisma/client').Prisma.InputJsonValue,
        status: 'processing',
      },
    });

    try {
      const chunks = chunkText(input.content);
      const embeddings = await this.embeddingProvider.embedBatch(chunks);

      for (let i = 0; i < chunks.length; i++) {
        const chunkContent = chunks[i] as string;
        const chunkEmbedding = embeddings[i] as number[];

        await this.vectorStore.upsert({
          id: generateId(),
          documentId: document.id,
          tenantId,
          content: chunkContent,
          metadata: {
            ...input.metadata,
            title: input.title,
            chunkIndex: i,
          },
          embedding: chunkEmbedding,
        });
      }

      const updatedDocument = await db.knowledgeDocument.update({
        where: { id: document.id },
        data: {
          status: 'indexed',
          chunkCount: chunks.length,
        },
      });

      return updatedDocument;
    } catch (error) {
      await db.knowledgeDocument.update({
        where: { id: document.id },
        data: { status: 'failed' },
      });

      throw error;
    }
  }

  async search(tenantId: string, input: SearchKnowledgeInput): Promise<SearchResult[]> {
    const queryEmbedding = await this.embeddingProvider.embed(input.query);

    const results = await this.vectorStore.search({
      embedding: queryEmbedding,
      tenantId,
      topK: input.topK,
    });

    return results.map((result) => ({
      score: result.score,
      content: result.content,
      metadata: result.metadata,
    }));
  }

  async buildContext(
    tenantId: string,
    query: string,
    topK: number = 5,
  ): Promise<BuildContextResult> {
    const queryEmbedding = await this.embeddingProvider.embed(query);

    const sources = await this.vectorStore.search({
      embedding: queryEmbedding,
      tenantId,
      topK,
    });

    const context = sources
      .map((source) => {
        const title = (source.metadata['title'] as string) ?? 'Unknown';
        return `---\nSource: ${title}\n${source.content}\n---`;
      })
      .join('\n');

    return { context, sources };
  }

  async deleteDocument(tenantId: string, documentId: string): Promise<void> {
    const db = getDatabase();

    const document = await db.knowledgeDocument.findFirst({
      where: { id: documentId, tenantId },
    });

    if (!document) {
      throw new Error(`Document ${documentId} not found for tenant ${tenantId}`);
    }

    await this.vectorStore.deleteByDocument(documentId);

    await db.knowledgeDocument.delete({
      where: { id: documentId },
    });
  }

  async listDocuments(tenantId: string) {
    const db = getDatabase();

    return db.knowledgeDocument.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
    });
  }
}
