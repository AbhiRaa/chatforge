import type { SendMessageInput } from './chat.schema.js';

export class ChatService {
  async sendMessage(_tenantId: string, _input: SendMessageInput): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }

  async getConversation(_tenantId: string, _conversationId: string): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }

  async listConversations(_tenantId: string): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }
}
