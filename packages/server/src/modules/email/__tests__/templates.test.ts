import { describe, it, expect } from 'vitest';

import {
  passwordResetTemplate,
  teamInviteTemplate,
  webhookDeadLetterTemplate,
  workspaceDeletionScheduledTemplate,
} from '../templates/index.js';

describe('passwordResetTemplate', () => {
  const link = 'http://localhost:3000/reset-password?token=abc';

  it('renders the ChatForge-branded subject', () => {
    expect(passwordResetTemplate.subject({ userName: 'Ada', resetLink: link })).toBe(
      'Reset your ChatForge password',
    );
  });

  it('embeds the reset link in text + html', () => {
    const text = passwordResetTemplate.text({ userName: 'Ada', resetLink: link });
    const html = passwordResetTemplate.html({ userName: 'Ada', resetLink: link });
    expect(text).toContain(link);
    expect(html).toContain(`href="${link}"`);
    expect(text).toContain('Hi Ada,');
    expect(html).toContain('Hi Ada,');
  });

  it('falls back to "there" when name is empty', () => {
    const text = passwordResetTemplate.text({ userName: '', resetLink: link });
    expect(text).toContain('Hi there,');
  });

  it('escapes HTML in the user name', () => {
    const html = passwordResetTemplate.html({
      userName: '<script>alert(1)</script>',
      resetLink: link,
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('webhookDeadLetterTemplate', () => {
  const createdAt = new Date('2026-04-22T10:00:00Z');

  const baseVars = {
    leadId: 'lead-42',
    webhookUrl: 'https://acme.local/hook',
    lastError: 'HTTP 500: upstream failure',
    retryCount: 3,
    lead: {
      name: 'Jane Doe',
      email: 'jane@example.com',
      phone: '+911234567890',
      type: 'bulk_inquiry',
      priority: 'high',
      score: 72,
      createdAt,
    },
  };

  it('renders subject and includes every lead field', () => {
    expect(webhookDeadLetterTemplate.subject(baseVars)).toBe(
      'Lead webhook delivery failed',
    );
    const text = webhookDeadLetterTemplate.text(baseVars);
    expect(text).toContain('lead-42');
    expect(text).toContain('Jane Doe');
    expect(text).toContain('jane@example.com');
    expect(text).toContain('+911234567890');
    expect(text).toContain('bulk_inquiry');
    expect(text).toContain('high');
    expect(text).toContain('72');
    expect(text).toContain(createdAt.toISOString());
    expect(text).toContain('https://acme.local/hook');
    expect(text).toContain('HTTP 500');
  });

  it('substitutes em-dash for null fields', () => {
    const text = webhookDeadLetterTemplate.text({
      ...baseVars,
      retryCount: null,
      lead: { ...baseVars.lead, name: null, phone: null },
    });
    expect(text).toContain('Name: —');
    expect(text).toContain('Phone: —');
    expect(text).toContain('Retry count: —');
  });

  it('escapes HTML in lead fields', () => {
    const html = webhookDeadLetterTemplate.html({
      ...baseVars,
      lead: { ...baseVars.lead, name: '<img src=x>' },
    });
    expect(html).not.toContain('<img src=x>');
    expect(html).toContain('&lt;img src=x&gt;');
  });
});

describe('teamInviteTemplate', () => {
  const vars = {
    inviterName: 'Alice',
    tenantName: 'Acme Widgets',
    roleDescription: 'an admin',
    acceptUrl: 'http://localhost:3000/accept-invite?token=abc',
    expiresInText: 'in 7 days',
  };

  it('uses the TENANT name in the subject (no ChatForge leak)', () => {
    expect(teamInviteTemplate.subject(vars)).toBe("You've been invited to Acme Widgets");
  });

  it('names the inviter, tenant, and role in body', () => {
    const text = teamInviteTemplate.text(vars);
    expect(text).toContain('Alice invited you to join Acme Widgets as an admin');
    expect(text).toContain(vars.acceptUrl);
    expect(text).toContain('in 7 days');
  });

  it('never contains the word ChatForge', () => {
    const text = teamInviteTemplate.text(vars);
    const html = teamInviteTemplate.html(vars);
    expect(text.toLowerCase()).not.toContain('chatforge');
    expect(html.toLowerCase()).not.toContain('chatforge');
  });

  it('HTML-escapes tenant and inviter names', () => {
    const html = teamInviteTemplate.html({
      ...vars,
      tenantName: 'Acme & Co "Widgets"',
      inviterName: '<b>Alice</b>',
    });
    expect(html).toContain('Acme &amp; Co &quot;Widgets&quot;');
    expect(html).toContain('&lt;b&gt;Alice&lt;/b&gt;');
  });
});

describe('workspaceDeletionScheduledTemplate', () => {
  const vars = {
    tenantName: 'Acme Widgets',
    purgeAtHuman: 'Tue, 29 Apr 2026 12:00:00 GMT',
  };

  it('subject mentions the tenant name', () => {
    expect(workspaceDeletionScheduledTemplate.subject(vars)).toContain('Acme Widgets');
  });

  it('text and html both reference the purge date + restoration instructions', () => {
    const text = workspaceDeletionScheduledTemplate.text(vars);
    const html = workspaceDeletionScheduledTemplate.html(vars);
    expect(text).toContain('Tue, 29 Apr 2026 12:00:00 GMT');
    expect(html).toContain('Tue, 29 Apr 2026 12:00:00 GMT');
    expect(text).toContain('Restore');
    expect(html).toContain('Restore');
  });
});
