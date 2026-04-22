import type { EmailTemplate } from './types.js';
import { escapeHtml } from './types.js';

export interface TeamInviteVars {
  /** Human-readable inviter name (falls back to the inviter's email at call site). */
  inviterName: string;
  /** The workspace the invitee is joining. Appears in the subject + body. */
  tenantName: string;
  /** Copy-ready description of the role ("an admin", "a member (read-write)", etc.). */
  roleDescription: string;
  /** Absolute URL to the invite-acceptance page. */
  acceptUrl: string;
  /** Human-readable expiry window (e.g. "in 7 days"). */
  expiresInText: string;
}

/**
 * End-user-facing. The invitee is about to become part of the TENANT's
 * workspace, so the email must speak from the tenant's brand — never expose
 * "ChatForge" in subject or body. resolveEmailConfig(tenant, 'end-user')
 * provides the tenant-scoped sender so the From header matches too.
 */
export const teamInviteTemplate: EmailTemplate<TeamInviteVars> = {
  id: 'team-invite',
  subject: (v) => `You've been invited to ${v.tenantName}`,
  text: (v) =>
    [
      'Hi,',
      '',
      `${v.inviterName} invited you to join ${v.tenantName} as ${v.roleDescription}.`,
      '',
      'Click the link below to set your password and get started:',
      '',
      v.acceptUrl,
      '',
      `This invitation expires ${v.expiresInText}.`,
      '',
      "If you weren't expecting this, you can safely ignore the email.",
    ].join('\n'),
  html: (v) => {
    const inviter = escapeHtml(v.inviterName);
    const tenant = escapeHtml(v.tenantName);
    const role = escapeHtml(v.roleDescription);
    const link = escapeHtml(v.acceptUrl);
    const expiresIn = escapeHtml(v.expiresInText);
    return [
      '<p>Hi,</p>',
      `<p>${inviter} invited you to join <strong>${tenant}</strong> as ${role}.</p>`,
      '<p>Click the link below to set your password and get started:</p>',
      `<p><a href="${link}">${link}</a></p>`,
      `<p>This invitation expires ${expiresIn}.</p>`,
      "<p>If you weren't expecting this, you can safely ignore the email.</p>",
    ].join('\n');
  },
};
