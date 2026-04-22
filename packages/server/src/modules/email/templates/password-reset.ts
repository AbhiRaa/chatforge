import type { EmailTemplate } from './types.js';
import { escapeHtml } from './types.js';

export interface PasswordResetVars {
  userName: string;
  resetLink: string;
}

/**
 * Admin-facing. Stays ChatForge-branded — tenant admins are ChatForge
 * customers and should recognize the product name on the reset flow.
 */
export const passwordResetTemplate: EmailTemplate<PasswordResetVars> = {
  id: 'password-reset',
  subject: () => 'Reset your ChatForge password',
  text: (v) =>
    [
      `Hi ${v.userName || 'there'},`,
      '',
      'You requested a password reset. Click the link below to reset your password:',
      '',
      v.resetLink,
      '',
      'This link expires in 1 hour.',
      '',
      'If you did not request this, you can ignore this email — your password will stay the same.',
    ].join('\n'),
  html: (v) => {
    const name = escapeHtml(v.userName || 'there');
    const link = escapeHtml(v.resetLink);
    return [
      `<p>Hi ${name},</p>`,
      '<p>You requested a password reset. Click the link below to reset your password:</p>',
      `<p><a href="${link}">${link}</a></p>`,
      '<p>This link expires in 1 hour.</p>',
      '<p>If you did not request this, you can ignore this email — your password will stay the same.</p>',
    ].join('\n');
  },
};
