import { generateId } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { parseEnv } from '../../config/env.js';
import { createLLMProvider, type LLMProvider, type LLMMessage } from '../../lib/index.js';
import { KnowledgeService, type BuildContextResult } from '../knowledge/knowledge.service.js';
import {
  OrderTrackingService,
  type OrderTrackingConfig,
} from '../integration/order-tracking.service.js';
import type { SendMessageInput } from './chat.schema.js';

export interface TenantConfig {
  name: string;
  contactInfo?: string;
  orderTracking?: OrderTrackingConfig;
}

interface SendMessageResult {
  conversation: {
    id: string;
    tenantId: string;
    visitorId: string;
    metadata: unknown;
    startedAt: Date;
    endedAt: Date | null;
  };
  message: {
    id: string;
    conversationId: string;
    role: string;
    content: string;
    metadata: unknown;
    createdAt: Date;
  };
  sources: BuildContextResult['sources'];
}

interface SendMessageStreamResult {
  conversationId: string;
  stream: AsyncIterable<string>;
}

function buildSystemPrompt(tenantName: string, context: string, contactInfo?: string): string {
  const contactSuffix = contactInfo ? ` at ${contactInfo}` : '';
  return (
    `You are ${tenantName}'s assistant. Answer based ONLY on the provided context. ` +
    `If unsure, say you don't know and suggest contacting support${contactSuffix}.\n\n` +
    `Context:\n${context}`
  );
}

export class ChatService {
  private readonly llmProvider: LLMProvider;
  private readonly knowledgeService: KnowledgeService;
  private readonly orderTrackingService: OrderTrackingService;

  constructor() {
    const env = parseEnv();
    const apiKey =
      env.LLM_PROVIDER === 'openai' ? (env.OPENAI_API_KEY ?? '') : (env.ANTHROPIC_API_KEY ?? '');
    this.llmProvider = createLLMProvider(env.LLM_PROVIDER, apiKey);
    this.knowledgeService = new KnowledgeService();
    this.orderTrackingService = new OrderTrackingService();
  }

  async sendMessage(
    tenantId: string,
    input: SendMessageInput,
    tenantConfig: TenantConfig,
  ): Promise<SendMessageResult> {
    const db = getDatabase();

    const conversation = await this.getOrCreateConversation(
      tenantId,
      input.visitorId,
      input.sessionId,
    );

    const history = await this.getConversationHistory(conversation.id);

    const { context, sources } = await this.knowledgeService.buildContext(tenantId, input.message);

    const systemPrompt = buildSystemPrompt(tenantConfig.name, context, tenantConfig.contactInfo);

    await db.chatMessage.create({
      data: {
        id: generateId(),
        conversationId: conversation.id,
        role: 'user',
        content: input.message,
      },
    });

    const messages: LLMMessage[] = [
      { role: 'system', content: systemPrompt },
      ...history.map((msg: { role: string; content: string }) => ({
        role: msg.role as LLMMessage['role'],
        content: msg.content,
      })),
      { role: 'user' as const, content: input.message },
    ];

    const assistantContent = await this.llmProvider.chat(messages);

    const assistantMessage = await db.chatMessage.create({
      data: {
        id: generateId(),
        conversationId: conversation.id,
        role: 'assistant',
        content: assistantContent,
        metadata: {
          sources: sources.map((s) => ({
            id: s.id,
            documentId: s.documentId,
            score: s.score,
          })),
          tokenEstimate: Math.ceil(assistantContent.length / 4),
        },
      },
    });

    return {
      conversation,
      message: assistantMessage,
      sources,
    };
  }

  async sendMessageStream(
    tenantId: string,
    input: SendMessageInput,
    tenantConfig: TenantConfig,
  ): Promise<SendMessageStreamResult> {
    const db = getDatabase();

    const conversation = await this.getOrCreateConversation(
      tenantId,
      input.visitorId,
      input.sessionId,
    );

    await db.chatMessage.create({
      data: {
        id: generateId(),
        conversationId: conversation.id,
        role: 'user',
        content: input.message,
      },
    });

    // Check for order tracking intent before going to RAG
    if (tenantConfig.orderTracking) {
      const orderId = this.orderTrackingService.detectOrderIntent(input.message);
      if (orderId) {
        const result = await this.orderTrackingService.trackOrder(
          orderId,
          tenantConfig.orderTracking,
        );

        const content = result
          ? result.formattedResponse
          : `I couldn't find order #${orderId}. Please double-check the order number and try again, or contact support${tenantConfig.contactInfo ? ` at ${tenantConfig.contactInfo}` : ''}.`;

        await db.chatMessage.create({
          data: {
            id: generateId(),
            conversationId: conversation.id,
            role: 'assistant',
            content,
            metadata: { intent: 'order_tracking', orderId },
          },
        });

        async function* singleResponse(): AsyncIterable<string> {
          yield content;
        }

        return { conversationId: conversation.id, stream: singleResponse() };
      }
    }

    const history = await this.getConversationHistory(conversation.id);

    const { context, sources } = await this.knowledgeService.buildContext(tenantId, input.message);

    const systemPrompt = buildSystemPrompt(tenantConfig.name, context, tenantConfig.contactInfo);

    const messages: LLMMessage[] = [
      { role: 'system', content: systemPrompt },
      ...history.map((msg: { role: string; content: string }) => ({
        role: msg.role as LLMMessage['role'],
        content: msg.content,
      })),
      { role: 'user' as const, content: input.message },
    ];

    const llmStream = this.llmProvider.chatStream(messages);
    const conversationId = conversation.id;

    async function* tokenGenerator(): AsyncIterable<string> {
      let fullContent = '';

      for await (const token of llmStream) {
        fullContent += token;
        yield token;
      }

      await db.chatMessage.create({
        data: {
          id: generateId(),
          conversationId,
          role: 'assistant',
          content: fullContent,
          metadata: {
            sources: sources.map((s) => ({
              id: s.id,
              documentId: s.documentId,
              score: s.score,
            })),
            tokenEstimate: Math.ceil(fullContent.length / 4),
          },
        },
      });
    }

    return {
      conversationId: conversation.id,
      stream: tokenGenerator(),
    };
  }

  async getConversation(tenantId: string, conversationId: string) {
    const db = getDatabase();

    const conversation = await db.conversation.findFirst({
      where: {
        id: conversationId,
        tenantId,
      },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!conversation) {
      const error = new Error(`Conversation ${conversationId} not found`);
      (error as NodeJS.ErrnoException & { statusCode?: number }).statusCode = 404;
      throw error;
    }

    return conversation;
  }

  async listConversations(tenantId: string) {
    const db = getDatabase();

    return db.conversation.findMany({
      where: { tenantId },
      orderBy: { startedAt: 'desc' },
      include: {
        _count: {
          select: { messages: true },
        },
      },
    });
  }

  private async getOrCreateConversation(tenantId: string, visitorId: string, sessionId?: string) {
    const db = getDatabase();

    if (sessionId) {
      const existing = await db.conversation.findFirst({
        where: {
          id: sessionId,
          tenantId,
        },
      });

      if (existing) {
        return existing;
      }
    }

    const existing = await db.conversation.findFirst({
      where: {
        tenantId,
        visitorId,
        endedAt: null,
      },
      orderBy: { startedAt: 'desc' },
    });

    if (existing) {
      return existing;
    }

    return db.conversation.create({
      data: {
        id: generateId(),
        tenantId,
        visitorId,
      },
    });
  }

  private async getConversationHistory(conversationId: string) {
    const db = getDatabase();

    const messages = await db.chatMessage.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });

    return messages.reverse();
  }
}
