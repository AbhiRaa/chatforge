import type { EmailProvider, SendEmailInput, SendEmailResult } from './email-provider.js';

/**
 * MockEmailProvider — records every send in memory, never touches the network.
 *
 * Used automatically when NODE_ENV === 'test'. Tests inspect `getSentEmails()`
 * to assert on recipient, subject, body, and headers. `reset()` clears state
 * between tests (call from `beforeEach`).
 */
export class MockEmailProvider implements EmailProvider {
  readonly name = 'mock' as const;

  private readonly sent: Array<SendEmailInput & { messageId: string }> = [];

  /**
   * When set, send() throws this error instead of recording. Used by tests
   * that need to exercise the caller's failure-handling branch.
   */
  private failNextWith: Error | null = null;

  async send(input: SendEmailInput): Promise<SendEmailResult> {
    if (this.failNextWith) {
      const err = this.failNextWith;
      this.failNextWith = null;
      throw err;
    }
    const messageId = `mock-${this.sent.length + 1}-${Date.now()}`;
    this.sent.push({ ...input, messageId });
    return { messageId, provider: this.name };
  }

  getSentEmails(): ReadonlyArray<SendEmailInput & { messageId: string }> {
    return this.sent;
  }

  lastEmail(): (SendEmailInput & { messageId: string }) | undefined {
    return this.sent[this.sent.length - 1];
  }

  reset(): void {
    this.sent.length = 0;
    this.failNextWith = null;
  }

  failNextSendWith(err: Error): void {
    this.failNextWith = err;
  }
}
