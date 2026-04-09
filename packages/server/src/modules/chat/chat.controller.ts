import type { Request, Response } from 'express';
import { ChatService } from './chat.service.js';
import { SendMessageSchema, GetConversationSchema } from './chat.schema.js';

export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  async sendMessage(req: Request, res: Response): Promise<void> {
    const input = SendMessageSchema.parse(req.body);
    const tenantId = String(req.params['tenantId']);
    await this.chatService.sendMessage(tenantId, input);
    res.status(200).json({ ok: true });
  }

  async getConversation(req: Request, res: Response): Promise<void> {
    const { conversationId } = GetConversationSchema.parse(req.params);
    const tenantId = String(req.params['tenantId']);
    await this.chatService.getConversation(tenantId, conversationId);
    res.status(200).json({ ok: true });
  }
}
