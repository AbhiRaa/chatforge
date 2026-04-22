import { describe, it, expect, vi } from 'vitest';

import { SmtpEmailProvider } from '../providers/smtp-email-provider.js';

describe('SmtpEmailProvider', () => {
  it('formats display names as RFC 5322 addresses and forwards to Nodemailer', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: '<abc@x>' });
    const fakeTransport = { sendMail } as unknown as import('nodemailer').Transporter;

    const provider = new SmtpEmailProvider({
      host: 'smtp.local',
      port: 587,
      user: 'u',
      pass: 'p',
      transporter: fakeTransport,
    });

    const result = await provider.send({
      to: { email: 'owner@acme.local', name: 'Owner' },
      from: { email: 'noreply@chatforge.dev', name: 'ChatForge' },
      replyTo: { email: 'support@acme.local', name: 'Acme Support' },
      subject: 'Hi',
      text: 't',
      html: '<p>h</p>',
      headers: { 'X-Trace': 'abc' },
    });

    expect(result.provider).toBe('smtp');
    expect(result.messageId).toBe('<abc@x>');
    expect(sendMail).toHaveBeenCalledTimes(1);
    const call = sendMail.mock.calls[0]![0];
    expect(call.from).toBe('"ChatForge" <noreply@chatforge.dev>');
    expect(call.to).toBe('"Owner" <owner@acme.local>');
    expect(call.replyTo).toBe('"Acme Support" <support@acme.local>');
    expect(call.headers).toEqual({ 'X-Trace': 'abc' });
  });

  it('falls back to bare email when no name is provided', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: '<id>' });
    const fakeTransport = { sendMail } as unknown as import('nodemailer').Transporter;

    const provider = new SmtpEmailProvider({
      host: 'h',
      port: 587,
      user: 'u',
      pass: 'p',
      transporter: fakeTransport,
    });

    await provider.send({
      to: { email: 'a@b.local' },
      from: { email: 'c@d.local', name: 'Sender' },
      subject: 's',
      text: 't',
      html: 'h',
    });

    const call = sendMail.mock.calls[0]![0];
    expect(call.to).toBe('a@b.local');
  });

  it('escapes quotes in display name', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: '<id>' });
    const fakeTransport = { sendMail } as unknown as import('nodemailer').Transporter;

    const provider = new SmtpEmailProvider({
      host: 'h',
      port: 587,
      user: 'u',
      pass: 'p',
      transporter: fakeTransport,
    });

    await provider.send({
      to: { email: 'x@y.local', name: 'Ada "The Bot" Lovelace' },
      from: { email: 'c@d.local', name: 'Sender' },
      subject: 's',
      text: 't',
      html: 'h',
    });

    const call = sendMail.mock.calls[0]![0];
    expect(call.to).toBe('"Ada \\"The Bot\\" Lovelace" <x@y.local>');
  });
});
