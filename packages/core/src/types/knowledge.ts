import { z } from 'zod';

export const DocumentStatusSchema = z.enum(['pending', 'processing', 'indexed', 'failed']);
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

export const DocumentTypeSchema = z.enum(['PRODUCT', 'FAQ', 'POLICY', 'CUSTOM']);
export type DocumentType = z.infer<typeof DocumentTypeSchema>;

export const KnowledgeDocumentSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  type: DocumentTypeSchema,
  sourceId: z.string().optional(),
  title: z.string(),
  content: z.string(),
  sourceUrl: z.string().url().optional(),
  metadata: z.record(z.unknown()).default({}),
  status: DocumentStatusSchema,
  chunkCount: z.number().int().nonnegative().default(0),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type KnowledgeDocument = z.infer<typeof KnowledgeDocumentSchema>;

export const KnowledgeChunkSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
  tenantId: z.string().uuid(),
  content: z.string(),
  metadata: z.record(z.unknown()).default({}),
  createdAt: z.date(),
});

export type KnowledgeChunk = z.infer<typeof KnowledgeChunkSchema>;
