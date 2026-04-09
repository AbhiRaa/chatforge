export class RestClient {
  constructor(
    private readonly baseUrl: string,
    private readonly tenantId: string,
  ) {}

  async sendMessage(sessionId: string, message: string): Promise<unknown> {
    const res = await fetch(`${this.baseUrl}/api/chat/${this.tenantId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, message }),
    });
    return res.json();
  }

  async getConversation(conversationId: string): Promise<unknown> {
    const res = await fetch(
      `${this.baseUrl}/api/chat/${this.tenantId}/conversations/${conversationId}`,
    );
    return res.json();
  }
}
