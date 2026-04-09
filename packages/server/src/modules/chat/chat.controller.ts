import type { Request, Response } from 'express';

import { HTTP_STATUS } from '@chatforge/core';

import { SendMessageSchema, GetConversationSchema, ProductSearchSchema } from './chat.schema.js';
import { ChatService, type TenantConfig } from './chat.service.js';
import type { ProductSearchService } from './productSearch.service.js';

function extractTenantConfig(res: Response): { tenantId: string; tenantConfig: TenantConfig } {
  const tenantId = res.locals['tenantId'] as string;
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
  constructor(
    private readonly chatService: ChatService,
    private readonly productSearchService?: ProductSearchService,
  ) {}

  async sendMessage(req: Request, res: Response): Promise<void> {
    const input = SendMessageSchema.parse(req.body);
    const { tenantId, tenantConfig } = extractTenantConfig(res);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    try {
      const { conversationId, stream } = await this.chatService.sendMessageStream(
        tenantId,
        input,
        tenantConfig,
      );

      for await (const token of stream) {
        res.write(`data: ${JSON.stringify({ token })}\n\n`);
      }

      res.write(`data: ${JSON.stringify({ done: true, conversationId })}\n\n`);
      res.end();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Internal server error';
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      res.end();
    }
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

  async searchProducts(req: Request, res: Response): Promise<void> {
    if (!this.productSearchService) {
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({ error: 'Product search not configured' });
      return;
    }

    const input = ProductSearchSchema.parse(req.body);
    const tenantId = res.locals['tenantId'] as string;

    const results = await this.productSearchService.searchProducts(
      tenantId,
      input.query,
      input.limit,
    );

    res.status(HTTP_STATUS.OK).json({ results });
  }
}
