export const APP_NAME = 'ChatForge';

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_CONVERSATION_MESSAGES = 200;

export const SUPPORTED_LLM_PROVIDERS = ['openai', 'anthropic'] as const;
export type LLMProvider = (typeof SUPPORTED_LLM_PROVIDERS)[number];

export const SUPPORTED_EMBEDDING_PROVIDERS = ['openai'] as const;
export type EmbeddingProvider = (typeof SUPPORTED_EMBEDDING_PROVIDERS)[number];

export { STOP_WORDS } from './stop-words.js';

export const HTTP_STATUS = {
  OK: 200,
  CREATED: 201,
  NO_CONTENT: 204,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_SERVER_ERROR: 500,
} as const;
