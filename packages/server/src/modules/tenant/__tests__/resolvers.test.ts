import { describe, it, expect } from 'vitest';

import { resolveWebhookSource } from '../resolvers.js';

describe('resolveWebhookSource', () => {
  it('returns undefined for null/undefined config', () => {
    expect(resolveWebhookSource(null)).toBeUndefined();
    expect(resolveWebhookSource(undefined)).toBeUndefined();
  });

  it('returns undefined for empty config', () => {
    expect(resolveWebhookSource({})).toBeUndefined();
  });

  it('returns undefined when integrations block is missing', () => {
    expect(resolveWebhookSource({ webhookUrl: 'https://example.com' })).toBeUndefined();
  });

  it('returns undefined when integrations is not a plain object', () => {
    expect(resolveWebhookSource({ integrations: 'acme' })).toBeUndefined();
    expect(resolveWebhookSource({ integrations: [] })).toBeUndefined();
    expect(resolveWebhookSource({ integrations: null })).toBeUndefined();
  });

  it('returns undefined when webhookSourceName is missing', () => {
    expect(resolveWebhookSource({ integrations: {} })).toBeUndefined();
  });

  it('returns undefined when webhookSourceName is not a string', () => {
    expect(resolveWebhookSource({ integrations: { webhookSourceName: 42 } })).toBeUndefined();
    expect(resolveWebhookSource({ integrations: { webhookSourceName: null } })).toBeUndefined();
  });

  it('returns undefined when webhookSourceName is empty or whitespace', () => {
    expect(resolveWebhookSource({ integrations: { webhookSourceName: '' } })).toBeUndefined();
    expect(resolveWebhookSource({ integrations: { webhookSourceName: '   ' } })).toBeUndefined();
  });

  it('returns the trimmed name when configured', () => {
    expect(
      resolveWebhookSource({ integrations: { webhookSourceName: 'acme' } }),
    ).toBe('acme');
    expect(
      resolveWebhookSource({ integrations: { webhookSourceName: '  acme  ' } }),
    ).toBe('acme');
  });
});
