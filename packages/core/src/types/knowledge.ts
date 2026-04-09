import { z } from 'zod';

export const DocumentStatusSchema = z.enum(['pending', 'processing', 'indexed', 'failed']);
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

export const KnowledgeDocumentSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  title: z.string(),
  sourceUrl: z.string().url().optional(),
  status: DocumentStatusSchema,
  chunkCount: z.number().int().nonnegative().default(0),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type KnowledgeDocument = z.infer<typeof KnowledgeDocumentSchema>;
