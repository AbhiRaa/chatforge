import { describe, it, expect, beforeEach, vi } from 'vitest';

const mockEnv = {
  EMAIL_FROM_ADDRESS: 'noreply@chatforge.dev',
  EMAIL_DOMAIN: 'mail.chatforge.dev',
};

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => mockEnv,
}));

import { resolveEmailConfig } from '../resolve-email-config.js';

describe('resolveEmailConfig', () => {
  beforeEach(() => {
    mockEnv.EMAIL_FROM_ADDRESS = 'noreply@chatforge.dev';
    mockEnv.EMAIL_DOMAIN = 'mail.chatforge.dev';
  });

  const baseTenant = {
    name: 'Acme Widgets',
    slug: 'acme',
    config: {},
  };

  describe('admin kind', () => {
    it('uses EMAIL_FROM_ADDRESS with ChatForge sender name', () => {
      const result = resolveEmailConfig(baseTenant, 'admin');
      expect(result.from).toEqual({
        email: 'noreply@chatforge.dev',
        name: 'ChatForge',
      });
      expect(result.replyTo).toBeUndefined();
    });

    it('ignores tenant email config (admin stays ChatForge-branded)', () => {
      const result = resolveEmailConfig(
        {
          ...baseTenant,
          config: { email: { senderName: 'Acme Support', replyTo: 'support@acme.local' } },
        },
        'admin',
      );
      expect(result.from.name).toBe('ChatForge');
      expect(result.from.email).toBe('noreply@chatforge.dev');
      expect(result.replyTo).toBeUndefined();
    });

    it('respects EMAIL_FROM_ADDRESS override', () => {
      mockEnv.EMAIL_FROM_ADDRESS = 'admin@custom.host';
      const result = resolveEmailConfig(baseTenant, 'admin');
      expect(result.from.email).toBe('admin@custom.host');
    });
  });

  describe('end-user kind', () => {
    it('builds tenant-scoped from address on the ChatForge domain', () => {
      const result = resolveEmailConfig(baseTenant, 'end-user');
      expect(result.from).toEqual({
        email: 'acme@mail.chatforge.dev',
        name: 'Acme Widgets',
      });
      expect(result.replyTo).toBeUndefined();
    });

    it('uses senderName from tenant config when set', () => {
      const result = resolveEmailConfig(
        {
          ...baseTenant,
          config: { email: { senderName: 'Acme Support' } },
        },
        'end-user',
      );
      expect(result.from.name).toBe('Acme Support');
      expect(result.from.email).toBe('acme@mail.chatforge.dev');
    });

    it('adds replyTo when tenant config provides one', () => {
      const result = resolveEmailConfig(
        {
          ...baseTenant,
          config: { email: { replyTo: 'support@acme.local' } },
        },
        'end-user',
      );
      expect(result.replyTo).toEqual({ email: 'support@acme.local' });
    });

    it('never emits "ChatForge" as the sender name for end-user emails', () => {
      const result = resolveEmailConfig(baseTenant, 'end-user');
      expect(result.from.name).toBe('Acme Widgets');
      expect(result.from.name).not.toBe('ChatForge');
    });

    it('handles missing config gracefully', () => {
      const result = resolveEmailConfig(
        { name: 'X', slug: 'x', config: null as unknown },
        'end-user',
      );
      expect(result.from.email).toBe('x@mail.chatforge.dev');
      expect(result.from.name).toBe('X');
      expect(result.replyTo).toBeUndefined();
    });

    it('sanitizes slugs with unexpected characters', () => {
      const result = resolveEmailConfig(
        { name: 'Weird', slug: 'Foo.BAR!', config: {} },
        'end-user',
      );
      expect(result.from.email).toBe('foo-bar-@mail.chatforge.dev');
    });
  });
});
