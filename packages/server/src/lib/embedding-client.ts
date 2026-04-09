export interface EmbeddingClient {
  embed(texts: string[]): Promise<number[][]>;
}

export function createEmbeddingClient(_provider: string, _apiKey: string, _model: string): EmbeddingClient {
  // TODO: implement provider-specific clients
  throw new Error('Not implemented');
}
