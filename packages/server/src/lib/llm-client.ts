export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMClient {
  chat(messages: LLMMessage[]): Promise<string>;
  chatStream(messages: LLMMessage[]): AsyncIterable<string>;
}

export function createLLMClient(_provider: string, _apiKey: string): LLMClient {
  // TODO: implement provider-specific clients
  throw new Error('Not implemented');
}
