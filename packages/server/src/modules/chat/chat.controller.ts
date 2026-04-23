import type { Request, Response } from 'express';

import { HTTP_STATUS } from '@chatforge/core';

import { getTenantId } from '../../lib/request-context.js';
import { chatMessagesTotal, activeSseConnections } from '../../middleware/metrics.js';
import {
  SendMessageSchema,
  GetConversationSchema,
  GetHistorySchema,
  ProductSearchSchema,
  CaptureLeadSchema,
  MessageFeedbackSchema,
  MessageFeedbackParamsSchema,
} from './chat.schema.js';
import { ChatService, type TenantConfig } from './chat.service.js';
import type { ProductSearchService } from './productSearch.service.js';
import { LeadService } from '../lead/lead.service.js';
import { FeedbackService } from './feedback.service.js';

function extractTenantConfig(res: Response): { tenantId: string; tenantConfig: TenantConfig } {
  const tenantId = getTenantId(res);
  const tenant = res.locals['tenant'] as {
    id: string;
    name: string;
    platform: string;
    siteUrl: string | null;
    config: Record<string, unknown>;
  };

  const config: TenantConfig = {
    name: tenant.name,
    contactInfo: tenant.config.contactInfo as string | undefined,
    handoffContact: tenant.config.handoffContact as string | undefined,
    handoff: tenant.config['handoff'] as TenantConfig['handoff'],
    webhookUrl: tenant.config.webhookUrl as string | undefined,
  };

  const wc = tenant.config.woocommerce as
    | { url: string; consumerKey: string; consumerSecret: string }
    | undefined;

  if (tenant.platform === 'WOOCOMMERCE' && wc?.consumerKey) {
    config.orderTracking = {
      woocommerce: {
        url: wc.url ?? tenant.siteUrl ?? '',
        consumerKey: wc.consumerKey,
        consumerSecret: wc.consumerSecret,
      },
      shiprocket: tenant.config.shiprocket as
        | { email: string; password: string }
        | undefined,
    };
  }

  return { tenantId, tenantConfig: config };
}

export class ChatController {
  private readonly leadService: LeadService;
  private readonly feedbackService: FeedbackService;

  constructor(
    private readonly chatService: ChatService,
    private readonly productSearchService?: ProductSearchService,
  ) {
    this.leadService = new LeadService();
    this.feedbackService = new FeedbackService();
  }

  async sendMessage(req: Request, res: Response): Promise<void> {
    const input = SendMessageSchema.parse(req.body);
    const { tenantId, tenantConfig } = extractTenantConfig(res);

    chatMessagesTotal.inc({ tenant_id: tenantId });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    activeSseConnections.inc();

    const heartbeat = setInterval(() => {
      res.write(':\n\n');
    }, 30_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      activeSseConnections.dec();
    });

    try {
      const { conversationId, assistantMessageId, stream, products, needsHandoff } =
        await this.chatService.sendMessageStream(tenantId, input, tenantConfig);

      // Send product cards before text stream if available
      if (products && products.length > 0) {
        res.write(
          `data: ${JSON.stringify({
            products: products.map((p) => ({
              id: p.id,
              name: p.name,
              price: p.price ? String(p.price) : null,
              description: p.description,
              image: p.images[0] ?? null,
              url: p.sourceUrl ?? '',
              sourceUrl: p.sourceUrl ?? '',
              stockStatus: p.stockStatus,
            })),
          })}\n\n`,
        );
      }

      for await (const token of stream) {
        res.write(`data: ${JSON.stringify({ token })}\n\n`);
      }

      const donePayload: Record<string, unknown> = {
        done: true,
        conversationId,
        messageId: assistantMessageId,
      };
      if (needsHandoff) {
        donePayload['needsHandoff'] = true;
      }

      clearInterval(heartbeat);
      res.write(`data: ${JSON.stringify(donePayload)}\n\n`);
      res.end();
    } catch (error) {
      clearInterval(heartbeat);
      const message = error instanceof Error ? error.message : 'Internal server error';
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      res.end();
    }
  }

  async captureLead(req: Request, res: Response): Promise<void> {
    const input = CaptureLeadSchema.parse(req.body);
    const tenantId = getTenantId(res);
    const tenantConfig = extractTenantConfig(res).tenantConfig;

    const lead = await this.leadService.capture({
      tenantId,
      conversationId: input.conversationId,
      email: input.email,
      name: input.name,
      phone: input.phone,
      interestedProduct: input.interestedProduct,
      visitorId: input.visitorId,
      productInterests: input.productInterests,
      webhookUrl: tenantConfig.webhookUrl,
    });

    res.status(HTTP_STATUS.CREATED).json(lead);
  }

  async getHistory(req: Request, res: Response): Promise<void> {
    const { visitorId, sessionId } = GetHistorySchema.parse(req.query);
    const tenantId = getTenantId(res);

    const result = await this.chatService.getHistory(tenantId, visitorId, sessionId);
    res.status(HTTP_STATUS.OK).json(result);
  }

  async getConversation(req: Request, res: Response): Promise<void> {
    const { conversationId } = GetConversationSchema.parse(req.params);
    const { tenantId } = extractTenantConfig(res);

    const conversation = await this.chatService.getConversation(tenantId, conversationId);
    res.status(HTTP_STATUS.OK).json(conversation);
  }

  async listConversations(_req: Request, res: Response): Promise<void> {
    const { tenantId } = extractTenantConfig(res);

    const conversations = await this.chatService.listConversations(tenantId);
    res.status(HTTP_STATUS.OK).json(conversations);
  }

  async submitFeedback(req: Request, res: Response): Promise<void> {
    const { messageId } = MessageFeedbackParamsSchema.parse(req.params);
    const { rating } = MessageFeedbackSchema.parse(req.body);
    const tenantId = getTenantId(res);

    await this.feedbackService.upsertFeedback(tenantId, messageId, rating);
    res.status(HTTP_STATUS.OK).json({ ok: true });
  }

  async searchProducts(req: Request, res: Response): Promise<void> {
    if (!this.productSearchService) {
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({ error: 'Product search not configured' });
      return;
    }

    const input = ProductSearchSchema.parse(req.body);
    const tenantId = getTenantId(res);

    const results = await this.productSearchService.searchProducts(
      tenantId,
      input.query,
      input.limit,
    );

    res.status(HTTP_STATUS.OK).json({ results });
  }
}
