import { describe, it, expect } from 'vitest';

import { LogOnlyEmailProvider } from '../providers/log-only-email-provider.js';

describe('LogOnlyEmailProvider', () => {
  it('returns a success result without throwing', async () => {
    const provider = new LogOnlyEmailProvider();
    const result = await provider.send({
      to: { email: 'user@x.local' },
      from: { email: 'noreply@chatforge.dev', name: 'ChatForge' },
      subject: 'Hello',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
    expect(result.provider).toBe('log-only');
    expect(result.messageId).toMatch(/^log-only-\d+$/);
  });
});
