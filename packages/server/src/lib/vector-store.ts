export interface VectorSearchResult {
  id: string;
  score: number;
  content: string;
  metadata: Record<string, unknown>;
}

export interface VectorStore {
  upsert(id: string, vector: number[], content: string, metadata: Record<string, unknown>): Promise<void>;
  search(vector: number[], topK: number, filter?: Record<string, unknown>): Promise<VectorSearchResult[]>;
  delete(id: string): Promise<void>;
}

export function createVectorStore(): VectorStore {
  // TODO: implement pgvector-backed store
  throw new Error('Not implemented');
}
