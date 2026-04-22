import { generateId } from '@chatforge/core';
import pino from 'pino';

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
import type {
  IngestDocumentInput,
  SearchKnowledgeInput,
  UpdateDocumentInput,
} from './knowledge.schema.js';
import { UsageService } from '../usage/usage.service.js';

const logger = pino({ name: 'knowledge-service' });

export interface SearchResult {
  score: number;
  content: string;
  metadata: Record<string, unknown>;
}

export interface BuildContextResult {
  context: string;
  sources: VectorSearchResult[];
}

/**
 * Optional caller context threaded into `KnowledgeHit` rows. Both fields are
 * nullable so bootstrap / test / back-office retrieval paths can call
 * `buildContext` without manufacturing a conversation.
 */
export interface BuildContextMeta {
  conversationId?: string;
  messageId?: string;
}

/**
 * Queries about policies, FAQs, contact info, shipping, returns, etc. benefit
 * from biasing retrieval toward non-product documents. Without this bias a
 * catalog of 2000+ product docs tends to dominate the top-K for vague queries
 * like "what is your return policy?", drowning out the one FAQ/POLICY chunk
 * that actually answers the question.
 *
 * The regex is deliberately broad (prefix matches via `\b` with no trailing
 * anchor) so morphological variants like warrant/warranty/warranties all hit.
 */
const POLICY_INTENT_REGEX =
  /\b(return|refund|warrant|dispatch|ship|engrav|charge|fee|contact|email|phone|polic|cod|upi|paymen|deliver|cancel|exchange|book|font|metro|address|location|office|store|gift|dealer|pay|order|faq|hours|support|track)/i;

export function detectPolicyIntent(query: string): boolean {
  return POLICY_INTENT_REGEX.test(query);
}

/**
 * Constant added to the cosine similarity of hits returned by the
 * type-filtered (FAQ/POLICY/CUSTOM) search. Tuned to be large enough that a
 * moderately-relevant policy chunk outranks a marginally-better product chunk,
 * but small enough that a clearly-irrelevant policy chunk still loses to a
 * strongly-matching product chunk. Revisit if we see policy spam on product
 * queries.
 */
const POLICY_BOOST = 0.15;

const POLICY_DOC_TYPES = ['FAQ', 'POLICY', 'CUSTOM'] as const;

export class KnowledgeService {
  private readonly embeddingProvider: EmbeddingProvider;
  private readonly vectorStore: VectorStore;
  private readonly usageService: UsageService;

  constructor() {
    const env = parseEnv();
    this.embeddingProvider = createEmbeddingProvider(
      env.EMBEDDING_PROVIDER,
      env.OPENAI_API_KEY ?? '',
      env.EMBEDDING_MODEL,
    );
    this.vectorStore = createVectorStore();
    this.usageService = new UsageService();
  }

  /**
   * Fire-and-forget wrapper for storage recompute so KnowledgeService
   * mutations never fail on observability errors.
   */
  private bumpStorage(tenantId: string): void {
    this.usageService.recomputeStorage(tenantId).catch((err: unknown) => {
      logger.warn({ err, tenantId }, 'recomputeStorage failed');
    });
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
        fileSize: Buffer.byteLength(input.content, 'utf8'),
        sourceUrl: input.sourceUrl,
        metadata: input.metadata as import('@prisma/client').Prisma.InputJsonValue,
        status: 'processing',
      },
    });

    this.bumpStorage(tenantId);

    try {
      const chunks = chunkText(input.content);
      const embeddings = await this.embeddingProvider.embedBatch(chunks);

      const upsertParams = chunks.map((chunkContent, i) => ({
        id: generateId(),
        documentId: document.id,
        tenantId,
        content: chunkContent as string,
        metadata: {
          ...input.metadata,
          title: input.title,
          chunkIndex: i,
        },
        embedding: embeddings[i] as number[],
      }));

      await this.vectorStore.batchUpsert(upsertParams);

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
    meta: BuildContextMeta = {},
  ): Promise<BuildContextResult> {
    const queryEmbedding = await this.embeddingProvider.embed(query);

    let sources: VectorSearchResult[];

    if (detectPolicyIntent(query)) {
      // Two parallel searches — unrestricted + FAQ/POLICY/CUSTOM-only — merged
      // with a constant boost on the type-filtered hits. This pulls policy
      // chunks above product chunks for questions about shipping, returns,
      // contact info, etc. without starving genuinely product-ish queries.
      const [general, policy] = await Promise.all([
        this.vectorStore.search({
          embedding: queryEmbedding,
          tenantId,
          topK,
        }),
        this.vectorStore.search({
          embedding: queryEmbedding,
          tenantId,
          topK,
          types: [...POLICY_DOC_TYPES],
        }),
      ]);

      const merged = new Map<string, VectorSearchResult>();
      for (const hit of general) {
        merged.set(hit.id, hit);
      }
      for (const hit of policy) {
        const boosted = { ...hit, score: hit.score + POLICY_BOOST };
        const existing = merged.get(hit.id);
        // Prefer the boosted entry whenever it outranks the existing one
        // (which will always be true for chunks only present in the policy
        // search, and usually true for chunks present in both).
        if (!existing || boosted.score > existing.score) {
          merged.set(hit.id, boosted);
        }
      }

      sources = [...merged.values()]
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);
    } else {
      sources = await this.vectorStore.search({
        embedding: queryEmbedding,
        tenantId,
        topK,
      });
    }

    const context = sources
      .map((source) => {
        const title = (source.metadata['title'] as string) ?? 'Unknown';
        return `---\nSource: ${title}\n${source.content}\n---`;
      })
      .join('\n');

    // Fire-and-forget hit tracking. Must never block the caller or surface
    // errors — retrieval latency belongs to the chat flow, not to telemetry.
    void this.recordHits(tenantId, sources, meta);

    return { context, sources };
  }

  /**
   * Records one `KnowledgeHit` row per returned source. Scores are clamped to
   * [0, 1] so the POLICY_BOOST (+0.15) applied upstream doesn't leak into the
   * confidence metric — downstream aggregation assumes normalized scores.
   *
   * Errors are logged and swallowed. A telemetry failure must never break
   * chat; this method is designed to be `void`'d by the caller.
   */
  private async recordHits(
    tenantId: string,
    sources: VectorSearchResult[],
    meta: BuildContextMeta,
  ): Promise<void> {
    if (sources.length === 0) return;

    try {
      const db = getDatabase();
      await db.knowledgeHit.createMany({
        data: sources.map((source) => ({
          id: generateId(),
          tenantId,
          documentId: source.documentId,
          chunkId: source.id,
          conversationId: meta.conversationId ?? null,
          messageId: meta.messageId ?? null,
          similarityScore: Math.min(1, Math.max(0, source.score)),
        })),
        skipDuplicates: true,
      });
    } catch (err) {
      logger.error(
        { err, tenantId, sourceCount: sources.length },
        'knowledge_hit.record_failed',
      );
    }
  }

  async reingest(
    tenantId: string,
    documentId: string,
    input: { title: string; content: string; type: IngestDocumentInput['type']; sourceUrl?: string; metadata: Record<string, unknown> },
  ) {
    const db = getDatabase();

    const existing = await db.knowledgeDocument.findFirst({
      where: { id: documentId, tenantId },
    });

    if (!existing) {
      throw new Error(`Document ${documentId} not found for tenant ${tenantId}`);
    }

    await db.knowledgeDocument.update({
      where: { id: documentId },
      data: { status: 'processing' },
    });

    try {
      await this.vectorStore.deleteByDocument(documentId, tenantId);
      await db.knowledgeChunk.deleteMany({ where: { documentId, tenantId } });

      const chunks = chunkText(input.content);
      const embeddings = await this.embeddingProvider.embedBatch(chunks);

      const upsertParams = chunks.map((chunkContent, i) => ({
        id: generateId(),
        documentId,
        tenantId,
        content: chunkContent as string,
        metadata: {
          ...input.metadata,
          title: input.title,
          chunkIndex: i,
        },
        embedding: embeddings[i] as number[],
      }));

      await this.vectorStore.batchUpsert(upsertParams);

      const updated = await db.knowledgeDocument.update({
        where: { id: documentId },
        data: {
          title: input.title,
          content: input.content,
          fileSize: Buffer.byteLength(input.content, 'utf8'),
          type: input.type,
          ...(input.sourceUrl !== undefined ? { sourceUrl: input.sourceUrl } : {}),
          metadata: input.metadata as import('@prisma/client').Prisma.InputJsonValue,
          status: 'indexed',
          chunkCount: chunks.length,
        },
      });

      this.bumpStorage(tenantId);

      return updated;
    } catch (error) {
      await db.knowledgeDocument.update({
        where: { id: documentId },
        data: { status: 'failed' },
      });
      throw error;
    }
  }

  async updateDocumentMetadata(
    tenantId: string,
    documentId: string,
    input: Pick<UpdateDocumentInput, 'title' | 'type' | 'sourceUrl' | 'metadata'>,
  ) {
    const db = getDatabase();

    const existing = await db.knowledgeDocument.findFirst({
      where: { id: documentId, tenantId },
    });

    if (!existing) {
      throw new Error(`Document ${documentId} not found for tenant ${tenantId}`);
    }

    return db.knowledgeDocument.update({
      where: { id: documentId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.sourceUrl !== undefined ? { sourceUrl: input.sourceUrl } : {}),
        ...(input.metadata !== undefined
          ? { metadata: input.metadata as import('@prisma/client').Prisma.InputJsonValue }
          : {}),
      },
    });
  }

  async deleteDocument(tenantId: string, documentId: string): Promise<void> {
    const db = getDatabase();

    const document = await db.knowledgeDocument.findFirst({
      where: { id: documentId, tenantId },
    });

    if (!document) {
      throw new Error(`Document ${documentId} not found for tenant ${tenantId}`);
    }

    await this.vectorStore.deleteByDocument(documentId, tenantId);

    await db.knowledgeDocument.delete({
      where: { id: documentId },
    });

    this.bumpStorage(tenantId);
  }

  async listDocuments(tenantId: string) {
    const db = getDatabase();

    return db.knowledgeDocument.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
    });
  }
}
