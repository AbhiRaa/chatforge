import { z } from 'zod';

export const IngestDocumentSchema = z.object({
  title: z.string().min(1),
  content: z.string().min(1),
  type: z.enum(['PRODUCT', 'FAQ', 'POLICY', 'CUSTOM']).default('CUSTOM'),
  sourceId: z.string().optional(),
  sourceUrl: z.string().url().optional(),
  metadata: z.record(z.unknown()).default({}),
});
export type IngestDocumentInput = z.infer<typeof IngestDocumentSchema>;

export const SearchKnowledgeSchema = z.object({
  query: z.string().min(1),
  topK: z.coerce.number().int().min(1).max(20).default(5),
});
export type SearchKnowledgeInput = z.infer<typeof SearchKnowledgeSchema>;
