import type { EmbeddingProvider } from './types.js';
import { OpenAIEmbeddingProvider } from './openai.provider.js';

export function createEmbeddingProvider(
  provider: 'openai',
  apiKey: string,
  model?: string,
): EmbeddingProvider {
  switch (provider) {
    case 'openai':
      return new OpenAIEmbeddingProvider(apiKey, model);
    default:
      throw new Error(`Unsupported embedding provider: ${provider as string}`);
  }
}
