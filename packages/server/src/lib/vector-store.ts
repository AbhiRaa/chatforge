import { PrismaClient } from '@prisma/client';

import { getDatabase } from '../config/database.js';

export interface VectorSearchResult {
  id: string;
  documentId: string;
  score: number;
  content: string;
  metadata: Record<string, unknown>;
}

export interface UpsertParams {
  id: string;
  documentId: string;
  tenantId: string;
  content: string;
  metadata: Record<string, unknown>;
  embedding: number[];
}

export interface SearchParams {
  embedding: number[];
  tenantId: string;
  topK: number;
  /**
   * Optional filter on the parent document's `type` (FAQ/POLICY/CUSTOM/PRODUCT).
   * When present, the query joins `knowledge_documents` and restricts to the
   * listed types. Used by `KnowledgeService.buildContext` to run a parallel
   * policy-only search alongside the unrestricted one.
   */
  types?: string[];
}

/** Interface for storing and searching document embeddings via pgvector. */
export interface VectorStore {
  /** Insert or update a single embedding chunk. */
  upsert(params: UpsertParams): Promise<void>;
  /** Insert or update multiple embedding chunks in batches of 50. */
  batchUpsert(params: UpsertParams[]): Promise<void>;
  /** Find the top-K most similar chunks to the given embedding, scoped by tenant. */
  search(params: SearchParams): Promise<VectorSearchResult[]>;
  /** Delete all embedding chunks for a document within a tenant. */
  deleteByDocument(documentId: string, tenantId: string): Promise<void>;
}

function formatEmbedding(embedding: number[]): string {
  return `[${embedding.join(',')}]`;
}

class PgVectorStore implements VectorStore {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async upsert(params: UpsertParams): Promise<void> {
    const { id, documentId, tenantId, content, metadata, embedding } = params;
    const embeddingLiteral = formatEmbedding(embedding);

    await this.prisma.$executeRawUnsafe(
      `INSERT INTO knowledge_chunks (id, document_id, tenant_id, content, metadata, embedding, created_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::vector, NOW())
       ON CONFLICT (id) DO UPDATE SET
         content    = EXCLUDED.content,
         metadata   = EXCLUDED.metadata,
         embedding  = EXCLUDED.embedding`,
      id,
      documentId,
      tenantId,
      content,
      JSON.stringify(metadata),
      embeddingLiteral,
    );
  }

  async batchUpsert(params: UpsertParams[]): Promise<void> {
    if (params.length === 0) return;

    const BATCH_SIZE = 50;
    for (let batchStart = 0; batchStart < params.length; batchStart += BATCH_SIZE) {
      const batch = params.slice(batchStart, batchStart + BATCH_SIZE);
      const COLS_PER_ROW = 6;
      const valuePlaceholders: string[] = [];
      const values: unknown[] = [];

      for (let i = 0; i < batch.length; i++) {
        const p = batch[i]!;
        const offset = i * COLS_PER_ROW;
        valuePlaceholders.push(
          `($${offset + 1},$${offset + 2},$${offset + 3},$${offset + 4},$${offset + 5}::jsonb,$${offset + 6}::vector,NOW())`,
        );
        values.push(
          p.id,
          p.documentId,
          p.tenantId,
          p.content,
          JSON.stringify(p.metadata),
          formatEmbedding(p.embedding),
        );
      }

      const sql =
        `INSERT INTO knowledge_chunks (id, document_id, tenant_id, content, metadata, embedding, created_at)\n` +
        `VALUES ${valuePlaceholders.join(', ')}\n` +
        `ON CONFLICT (id) DO UPDATE SET content=EXCLUDED.content, metadata=EXCLUDED.metadata, embedding=EXCLUDED.embedding`;

      await this.prisma.$executeRawUnsafe(sql, ...values);
    }
  }

  async search(params: SearchParams): Promise<VectorSearchResult[]> {
    const { embedding, tenantId, topK, types } = params;
    const embeddingLiteral = formatEmbedding(embedding);

    interface ChunkRow {
      id: string;
      document_id: string;
      content: string;
      metadata: Record<string, unknown>;
      score: number;
    }

    let rows: ChunkRow[];

    if (types && types.length > 0) {
      // Filtered variant: join knowledge_documents so we can restrict by type.
      // Uses the composite (tenant_id, type) index on knowledge_documents.
      rows = (await this.prisma.$queryRawUnsafe(
        `SELECT c.id, c.document_id, c.content, c.metadata,
                1 - (c.embedding <=> $1::vector) AS score
         FROM knowledge_chunks c
         JOIN knowledge_documents d ON d.id = c.document_id
         WHERE c.tenant_id = $2
           AND d.type::text = ANY($3::text[])
         ORDER BY c.embedding <=> $1::vector
         LIMIT $4`,
        embeddingLiteral,
        tenantId,
        types,
        topK,
      )) as ChunkRow[];
    } else {
      rows = (await this.prisma.$queryRawUnsafe(
        `SELECT id, document_id, content, metadata,
                1 - (embedding <=> $1::vector) AS score
         FROM knowledge_chunks
         WHERE tenant_id = $2
         ORDER BY embedding <=> $1::vector
         LIMIT $3`,
        embeddingLiteral,
        tenantId,
        topK,
      )) as ChunkRow[];
    }

    return rows.map((row) => ({
      id: row.id,
      documentId: row.document_id,
      score: Number(row.score),
      content: row.content,
      metadata: row.metadata,
    }));
  }

  async deleteByDocument(documentId: string, tenantId: string): Promise<void> {
    await this.prisma.$executeRawUnsafe(
      `DELETE FROM knowledge_chunks WHERE document_id = $1 AND tenant_id = $2`,
      documentId,
      tenantId,
    );
  }
}

/** Create a VectorStore backed by pgvector on the application's PostgreSQL database. */
export function createVectorStore(): VectorStore {
  return new PgVectorStore(getDatabase());
}
