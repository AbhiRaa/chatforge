export class SSEClient {
  private eventSource: EventSource | null = null;

  constructor(
    private readonly baseUrl: string,
    private readonly tenantId: string,
  ) {}

  connect(sessionId: string, onMessage: (data: string) => void): void {
    const url = `${this.baseUrl}/api/chat/${this.tenantId}/stream?sessionId=${sessionId}`;
    this.eventSource = new EventSource(url);
    this.eventSource.onmessage = (event) => {
      onMessage(event.data as string);
    };
  }

  disconnect(): void {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
  }
}
