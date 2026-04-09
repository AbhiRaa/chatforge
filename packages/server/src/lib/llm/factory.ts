import type { LLMProvider } from './types.js';
import { AnthropicProvider } from './anthropic.provider.js';
import { OpenAIProvider } from './openai.provider.js';

export function createLLMProvider(provider: 'openai' | 'anthropic', apiKey: string): LLMProvider {
  switch (provider) {
    case 'openai':
      return new OpenAIProvider(apiKey);
    case 'anthropic':
      return new AnthropicProvider(apiKey);
    default:
      throw new Error(`Unsupported LLM provider: ${provider as string}`);
  }
}
