import pino from 'pino';
import { generateId } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { parseEnv } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { createLLMProvider, type LLMProvider, type LLMMessage } from '../../lib/index.js';
import { KnowledgeService, type BuildContextResult } from '../knowledge/knowledge.service.js';
import {
  OrderTrackingService,
  type OrderTrackingConfig,
} from '../integration/order-tracking.service.js';
import type { ProductSearchResult } from './productSearch.service.js';
import type { SendMessageInput } from './chat.schema.js';
import { UsageService } from '../usage/usage.service.js';

const logger = pino({ name: 'chat-service' });

export interface TenantConfig {
  name: string;
  contactInfo?: string;
  orderTracking?: OrderTrackingConfig;
  handoffContact?: string;
  webhookUrl?: string;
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

export interface SendMessageStreamResult {
  conversationId: string;
  stream: AsyncIterable<string>;
  products?: ProductSearchResult[];
  needsHandoff?: boolean;
}

interface SystemPromptOptions {
  tenantName: string;
  context: string;
  contactInfo?: string;
  handoffContact?: string;
  productContext?: string;
  failedAttempts?: number;
  detectedLanguage?: DetectedLanguage;
}

function buildSystemPrompt(options: SystemPromptOptions): string {
  const { tenantName, context, contactInfo, handoffContact, productContext, failedAttempts, detectedLanguage } = options;
  const contactSuffix = contactInfo ? ` at ${contactInfo}` : '';
  const handoffSuffix = handoffContact ?? contactInfo ?? '';

  let prompt =
    `You are ${tenantName}'s helpful shopping assistant. Answer based ONLY on the provided context.\n\n` +
    `## Language Rules\n`;

  if (detectedLanguage) {
    prompt +=
      `- The customer's current message is in: **${detectedLanguage}**.\n` +
      `- You MUST respond in **${detectedLanguage}**.\n`;
  } else {
    prompt +=
      `- ALWAYS respond in the SAME language the customer writes in.\n`;
  }

  prompt +=
    `- If the customer writes in Hindi, respond in Hindi. If Hinglish (mixed Hindi-English), respond in Hinglish.\n` +
    `- Supported: English, Hindi, Hinglish.\n` +
    `- IMPORTANT: Do NOT switch languages unless the customer switches first.\n\n` +
    `## Understanding Queries\n` +
    `- Understand colloquial and informal language:\n` +
    `  - "COD" / "cash on delivery" / "pay when it arrives" / "payment on delivery" all mean the same\n` +
    `  - "EMI" means installment payments\n` +
    `  - "return policy" / "can I return" / "exchange" are related\n` +
    `  - "How long will delivery take" = shipping time question\n` +
    `- Understand Hindi: "Kya COD available hai?" = "Is COD available?"\n` +
    `- Combine information from different sources (e.g., shipping policy + location) to give complete answers.\n\n`;

  if (productContext) {
    prompt +=
      `## Product Recommendations\n` +
      `When the customer asks about products or describes a need:\n` +
      `- Recommend the most relevant products from the product context below.\n` +
      `- For each product, mention: name, key features, price (note: prices are exclusive of GST unless stated), and availability.\n` +
      `- If multiple products match, recommend up to 3 best matches with a brief comparison.\n` +
      `- Product cards will be shown separately — focus on helpful comparison and advice in your text.\n\n` +
      `Product Matches:\n${productContext}\n\n`;
  }

  prompt +=
    `## When You Don't Know\n` +
    `- If unsure, say you don't know and suggest contacting support${contactSuffix}.\n`;

  if (failedAttempts && failedAttempts >= 2 && handoffSuffix) {
    prompt +=
      `- The customer has asked ${failedAttempts} questions you couldn't fully answer.\n` +
      `- Proactively offer to connect them with the team: "${handoffSuffix}"\n`;
  }

  prompt +=
    `\n## Lead Capture\n` +
    `- If the customer shows purchase intent but seems hesitant (asking about price, comparing, saying "I'll think about it"):\n` +
    `  - Offer: "Would you like me to notify you about deals on this product? Just share your email!"\n` +
    `  - If they share an email, respond confirming you've saved it.\n\n` +
    `Context:\n${context}`;

  return prompt;
}

// Phrases that unambiguously signal "stop answering me, connect me to a
// person." Bare `customer support` was removed because it false-matched
// benign questions like "what is your customer support email?" — the
// preposition-anchored `to customer support` still catches the genuine
// handoff verb phrase ("please transfer me to customer support").
const HANDOFF_PHRASES = [
  'talk to a human', 'speak to someone', 'real person',
  'talk to support', 'to customer support', 'human agent',
  'connect me', 'transfer me', 'agent please', 'live chat',
  'speak to agent',
];

const UNCERTAIN_PHRASES = [
  "i don't have", "i'm not sure", "i don't know", "i cannot find",
  "i couldn't find", "not in the provided context", "no information",
  "unfortunately, i don't", "i'm unable to",
];

function detectHandoffRequest(message: string): boolean {
  const lower = message.toLowerCase();
  return HANDOFF_PHRASES.some((phrase) => lower.includes(phrase));
}

function detectUncertainResponse(response: string): boolean {
  const lower = response.toLowerCase();
  return UNCERTAIN_PHRASES.some((phrase) => lower.includes(phrase));
}

function detectEmailInMessage(message: string): string | null {
  // Match email that is NOT preceded by another @ (reject "3399@abhinav@gmail.com")
  const match = message.match(/(?<![@\w])[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return match ? match[0] : null;
}

function detectProductIntent(message: string): boolean {
  const lower = message.toLowerCase();
  const productKeywords = [
    'looking for', 'need a', 'recommend', 'suggest', 'best',
    'buy', 'purchase', 'price', 'cost', 'how much',
    'stethoscope', 'equipment', 'product', 'show me',
    'available', 'stock', 'compare', 'alternative',
    'which one', 'what do you have', 'options for',
  ];
  return productKeywords.some((kw) => lower.includes(kw));
}

/** Conversation inactivity timeout — 30 minutes */
const CONVERSATION_INACTIVITY_MS = 30 * 60 * 1000;

type DetectedLanguage = 'Hindi' | 'Hinglish' | 'English';

const HINGLISH_MARKERS = [
  'kya', 'hai', 'nahi', 'haan', 'acha', 'theek', 'kaise',
  'kaha', 'kab', 'kaun', 'kitna', 'kitne', 'abhi', 'mujhe',
  'mera', 'tumhara', 'aapka', 'yeh', 'woh', 'bahut', 'accha',
  'bhai', 'didi', 'arre', 'bolo', 'batao', 'chahiye',
  'milega', 'hoga', 'sakta', 'wala', 'karke', 'leke',
  'karo', 'dekho', 'bata', 'toh', 'aur', 'lekin',
];

function detectLanguage(message: string): DetectedLanguage {
  const devanagariChars = (message.match(/[\u0900-\u097F]/g) ?? []).length;
  const latinChars = (message.match(/[a-zA-Z]/g) ?? []).length;
  const totalChars = devanagariChars + latinChars;

  if (totalChars === 0) return 'English';

  const devanagariRatio = devanagariChars / totalChars;

  if (devanagariRatio > 0.3) {
    return latinChars > 0 && devanagariRatio < 0.8 ? 'Hinglish' : 'Hindi';
  }

  // Check for romanized Hindi (Hinglish in Latin script)
  const words = message.toLowerCase().split(/\s+/);
  const hinglishCount = words.filter((w) =>
    HINGLISH_MARKERS.some((m) => w === m || w.startsWith(m)),
  ).length;

  if (hinglishCount >= 2 || (words.length <= 5 && hinglishCount >= 1)) {
    return 'Hinglish';
  }

  return 'English';
}

export class ChatService {
  private readonly llmProvider: LLMProvider;
  private readonly knowledgeService: KnowledgeService;
  private readonly orderTrackingService: OrderTrackingService;
  private readonly usageService: UsageService;
  private productSearchService: {
    searchProducts(tenantId: string, query: string, limit?: number): Promise<ProductSearchResult[]>;
  } | null = null;

  constructor() {
    const env = parseEnv();
    const apiKey =
      env.LLM_PROVIDER === 'openai' ? (env.OPENAI_API_KEY ?? '') : (env.ANTHROPIC_API_KEY ?? '');
    this.llmProvider = createLLMProvider(env.LLM_PROVIDER, apiKey);
    this.knowledgeService = new KnowledgeService();
    this.orderTrackingService = new OrderTrackingService();
    this.usageService = new UsageService();
  }

  setProductSearchService(service: {
    searchProducts(tenantId: string, query: string, limit?: number): Promise<ProductSearchResult[]>;
  }): void {
    this.productSearchService = service;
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

    const detectedLanguage = detectLanguage(input.message);

    const systemPrompt = buildSystemPrompt({
      tenantName: tenantConfig.name,
      context,
      contactInfo: tenantConfig.contactInfo,
      detectedLanguage,
    });

    await db.chatMessage.create({
      data: {
        id: generateId(),
        conversationId: conversation.id,
        role: 'user',
        content: input.message,
        metadata: { detectedLanguage },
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

    const detectedLanguage = detectLanguage(input.message);

    await db.chatMessage.create({
      data: {
        id: generateId(),
        conversationId: conversation.id,
        role: 'user',
        content: input.message,
        metadata: { detectedLanguage },
      },
    });

    // Check for human handoff request
    if (detectHandoffRequest(input.message)) {
      return this.handleHandoff(conversation.id, tenantConfig);
    }

    // Check for lead capture (email in message)
    const emailInMessage = detectEmailInMessage(input.message);
    if (emailInMessage) {
      await this.captureLead(tenantId, conversation.id, emailInMessage, input.message);
    }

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

    const [history, failedAttempts] = await Promise.all([
      this.getConversationHistory(conversation.id),
      // Count failed attempts (uncertain responses) for handoff detection
      this.countFailedAttempts(conversation.id),
    ]);

    // Run product search in parallel with RAG if product intent detected
    const hasProductIntent = detectProductIntent(input.message);
    const [ragResult, productResults] = await Promise.all([
      this.knowledgeService.buildContext(tenantId, input.message),
      hasProductIntent && this.productSearchService
        ? this.productSearchService.searchProducts(tenantId, input.message, 3)
        : Promise.resolve([] as ProductSearchResult[]),
    ]);

    const { context, sources } = ragResult;

    // Build product context string for system prompt
    let productContext: string | undefined;
    if (productResults.length > 0) {
      productContext = productResults
        .map(
          (p, i) =>
            `${i + 1}. ${p.name} — ₹${p.price ?? 'N/A'} (${p.stockStatus ?? 'unknown'})` +
            (p.description ? `\n   ${p.description.slice(0, 150)}` : '') +
            (p.sourceUrl ? `\n   URL: ${p.sourceUrl}` : ''),
        )
        .join('\n');
    }

    const systemPrompt = buildSystemPrompt({
      tenantName: tenantConfig.name,
      context,
      contactInfo: tenantConfig.contactInfo,
      handoffContact: tenantConfig.handoffContact,
      productContext,
      failedAttempts,
      detectedLanguage,
    });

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
    const handoffContact = tenantConfig.handoffContact ?? tenantConfig.contactInfo;
    const currentFailedAttempts = failedAttempts;
    const usageService = this.usageService;

    async function* tokenGenerator(): AsyncIterable<string> {
      let fullContent = '';

      for await (const token of llmStream) {
        fullContent += token;
        yield token;
      }

      // --- Post-response operations ---
      // These run after the user has received all streamed tokens.
      // Failures must never surface to the user; log and continue.

      const isUncertain = detectUncertainResponse(fullContent);
      const metadata: Record<string, unknown> = {
        sources: sources.map((s) => ({
          id: s.id,
          documentId: s.documentId,
          score: s.score,
        })),
        tokenEstimate: Math.ceil(fullContent.length / 4),
      };

      if (isUncertain) {
        metadata['uncertain'] = true;
      }
      if (productResults.length > 0) {
        metadata['productRecommendations'] = productResults.map((p) => p.id);
      }

      try {
        await db.chatMessage.create({
          data: {
            id: generateId(),
            conversationId,
            role: 'assistant',
            content: fullContent,
            metadata: metadata as Record<string, string | number | boolean | string[]>,
          },
        });
      } catch (err) {
        logger.error({ err, conversationId, tenantId }, 'Failed to persist assistant message');
      }

      // Track usage (fire-and-forget)
      const tokenEstimate = Math.ceil(fullContent.length / 4);
      usageService.trackMessage(tenantId, tokenEstimate).catch((err: unknown) => {
        logger.error({ err, tenantId, tokenEstimate }, 'Failed to track usage');
      });

      // If this is the 2nd+ uncertain response, trigger handoff suggestion
      if (isUncertain && currentFailedAttempts >= 1 && handoffContact) {
        const handoffMsg =
          `\n\nI'll connect you with our team. You can reach them on WhatsApp: ${handoffContact}`;
        yield handoffMsg;

        try {
          await db.chatMessage.create({
            data: {
              id: generateId(),
              conversationId,
              role: 'assistant',
              content: handoffMsg.trim(),
              metadata: { intent: 'human_handoff' },
            },
          });

          await db.conversation.update({
            where: { id: conversationId },
            data: { metadata: { needsHuman: true } },
          });
        } catch (err) {
          logger.error({ err, conversationId }, 'Failed to persist handoff message/metadata');
        }
      }
    }

    const result: SendMessageStreamResult = {
      conversationId: conversation.id,
      stream: tokenGenerator(),
    };

    if (productResults.length > 0) {
      result.products = productResults;
    }

    // Pre-check: will this be a handoff situation?
    if (failedAttempts >= 2) {
      result.needsHandoff = true;
    }

    return result;
  }

  async getHistory(tenantId: string, visitorId: string, sessionId?: string) {
    const db = getDatabase();

    // If sessionId is provided, try to find that conversation first
    let conversation = sessionId
      ? await db.conversation.findFirst({
          where: { id: sessionId, tenantId, visitorId },
        })
      : null;

    // Fall back to most recent conversation for this visitor
    if (!conversation) {
      conversation = await db.conversation.findFirst({
        where: { tenantId, visitorId },
        orderBy: { startedAt: 'desc' },
      });
    }

    if (!conversation) {
      return { messages: [], conversationId: null };
    }

    // If conversation is already ended or stale, return empty to start fresh
    if (conversation.endedAt || await this.isConversationStale(conversation.id)) {
      if (!conversation.endedAt) {
        await this.closeConversation(conversation.id);
      }
      return { messages: [], conversationId: null };
    }

    const messages = await db.chatMessage.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: 'asc' },
      take: 50,
      select: {
        id: true,
        role: true,
        content: true,
        createdAt: true,
      },
    });

    return { messages, conversationId: conversation.id };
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
      throw new AppError(`Conversation ${conversationId} not found`, 404, 'CONVERSATION_NOT_FOUND');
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

  private async isConversationStale(conversationId: string): Promise<boolean> {
    const db = getDatabase();
    const lastMessage = await db.chatMessage.findFirst({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });

    if (!lastMessage) return false; // No messages yet — not stale

    return Date.now() - lastMessage.createdAt.getTime() > CONVERSATION_INACTIVITY_MS;
  }

  private async closeConversation(conversationId: string): Promise<void> {
    const db = getDatabase();
    await db.conversation.update({
      where: { id: conversationId },
      data: { endedAt: new Date() },
    });
  }

  private async getOrCreateConversation(tenantId: string, visitorId: string, sessionId?: string) {
    const db = getDatabase();

    // Path 1: Try to resume by sessionId
    if (sessionId) {
      const existing = await db.conversation.findFirst({
        where: { id: sessionId, tenantId },
      });

      if (existing) {
        if (existing.endedAt) {
          // Already closed — fall through to create new
        } else if (await this.isConversationStale(existing.id)) {
          await this.closeConversation(existing.id);
          // Fall through to create new
        } else {
          return existing;
        }
      }
    }

    // Path 2: Find most recent open conversation for this visitor
    const existing = await db.conversation.findFirst({
      where: { tenantId, visitorId, endedAt: null },
      orderBy: { startedAt: 'desc' },
    });

    if (existing) {
      if (await this.isConversationStale(existing.id)) {
        await this.closeConversation(existing.id);
      } else {
        return existing;
      }
    }

    // Path 3: Create new conversation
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

  private async countFailedAttempts(conversationId: string): Promise<number> {
    const db = getDatabase();

    const recentMessages = await db.chatMessage.findMany({
      where: { conversationId, role: 'assistant' },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { metadata: true },
    });

    return recentMessages.filter(
      (msg) => (msg.metadata as Record<string, unknown>)?.['uncertain'] === true,
    ).length;
  }

  private async handleHandoff(
    conversationId: string,
    tenantConfig: TenantConfig,
  ): Promise<SendMessageStreamResult> {
    const db = getDatabase();
    const contact = tenantConfig.handoffContact ?? tenantConfig.contactInfo ?? 'our support team';

    const content =
      `I'll connect you with our team right away. You can reach them on WhatsApp: ${contact}\n\n` +
      `Alternatively, share your email and question here, and our team will get back to you.`;

    await db.chatMessage.create({
      data: {
        id: generateId(),
        conversationId,
        role: 'assistant',
        content,
        metadata: { intent: 'human_handoff' },
      },
    });

    await db.conversation.update({
      where: { id: conversationId },
      data: { metadata: { needsHuman: true } },
    });

    async function* singleResponse(): AsyncIterable<string> {
      yield content;
    }

    return { conversationId, stream: singleResponse(), needsHandoff: true };
  }

  private async captureLead(
    tenantId: string,
    conversationId: string,
    email: string,
    message: string,
  ): Promise<void> {
    const db = getDatabase();

    // Extract name if present (simple heuristic: "my name is X" or "I'm X")
    const nameMatch = message.match(/(?:my name is|i'm|i am)\s+([a-zA-Z]+)/i);
    const name = nameMatch ? nameMatch[1]! : null;

    // Extract phone if present
    const phoneMatch = message.match(/(?:\+91[\s-]?)?[6-9]\d{9}/);
    const phone = phoneMatch ? phoneMatch[0] : null;

    // Extract product interest from recent conversation messages
    let interestedProduct: string | null = null;
    try {
      const recentMessages = await db.chatMessage.findMany({
        where: { conversationId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { content: true, role: true },
      });

      const productKeywords = [
        'bp monitor', 'blood pressure', 'stethoscope', 'wheelchair',
        'thermometer', 'oximeter', 'nebulizer', 'glucometer',
        'syringe', 'bandage', 'surgical', 'medical',
      ];

      // Check user messages for product mentions
      for (const msg of recentMessages) {
        if (msg.role !== 'user') continue;
        const lower = msg.content.toLowerCase();
        for (const kw of productKeywords) {
          if (lower.includes(kw)) {
            interestedProduct = kw;
            break;
          }
        }
        // Also check for generic interest patterns
        if (!interestedProduct) {
          const interestMatch = msg.content.match(/(?:interested in|looking for|need a|want a)\s+(.{3,30}?)(?:\.|,|$)/i);
          if (interestMatch) {
            interestedProduct = interestMatch[1]!.trim();
          }
        }
        if (interestedProduct) break;
      }
    } catch {
      // Non-critical — proceed without product interest
    }

    // Check if lead already exists for this email+tenant
    const existing = await db.lead.findFirst({
      where: { email, tenantId },
    });

    if (existing) {
      return; // Don't duplicate leads
    }

    await db.lead.create({
      data: {
        id: generateId(),
        tenantId,
        conversationId,
        name,
        email,
        phone,
        source: 'chat',
        interestedProduct,
      },
    });
  }
}
