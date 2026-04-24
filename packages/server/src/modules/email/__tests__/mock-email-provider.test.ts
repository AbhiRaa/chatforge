import { describe, it, expect, beforeEach } from 'vitest';

import { MockEmailProvider } from '../providers/mock-email-provider.js';
import type { SendEmailInput } from '../providers/email-provider.js';

const baseInput: SendEmailInput = {
  to: { email: 'owner@acme.local', name: 'Acme Owner' },
  from: { email: 'noreply@chatforge.dev', name: 'ChatForge' },
  subject: 'Hello',
  html: '<p>Hi</p>',
  text: 'Hi',
};

describe('MockEmailProvider', () => {
  let provider: MockEmailProvider;

  beforeEach(() => {
    provider = new MockEmailProvider();
  });

  it('records sends and returns a synthetic messageId', async () => {
    const result = await provider.send(baseInput);
    expect(result.provider).toBe('mock');
    expect(result.messageId).toMatch(/^mock-1-/);
    expect(provider.getSentEmails()).toHaveLength(1);
    expect(provider.getSentEmails()[0]!.to.email).toBe('owner@acme.local');
  });

  it('preserves multiple sends in order', async () => {
    await provider.send({ ...baseInput, subject: 'First' });
    await provider.send({ ...baseInput, subject: 'Second' });
    const sent = provider.getSentEmails();
    expect(sent).toHaveLength(2);
    expect(sent[0]!.subject).toBe('First');
    expect(sent[1]!.subject).toBe('Second');
    expect(provider.lastEmail()?.subject).toBe('Second');
  });

  it('reset() wipes state', async () => {
    await provider.send(baseInput);
    provider.reset();
    expect(provider.getSentEmails()).toHaveLength(0);
    expect(provider.lastEmail()).toBeUndefined();
  });

  it('failNextSendWith throws once then resumes normal behavior', async () => {
    provider.failNextSendWith(new Error('simulated outage'));
    await expect(provider.send(baseInput)).rejects.toThrow('simulated outage');
    // The failed send is NOT recorded — matches real providers.
    expect(provider.getSentEmails()).toHaveLength(0);

    const result = await provider.send(baseInput);
    expect(result.provider).toBe('mock');
    expect(provider.getSentEmails()).toHaveLength(1);
  });
});
