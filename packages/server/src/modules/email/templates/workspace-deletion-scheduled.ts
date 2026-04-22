import type { EmailTemplate } from './types.js';
import { escapeHtml } from './types.js';

export interface WorkspaceDeletionScheduledVars {
  tenantName: string;
  /** Human-readable UTC timestamp (e.g. `purgeAt.toUTCString()`). */
  purgeAtHuman: string;
}

/**
 * Admin-facing. The workspace OWNER scheduled a deletion of their own
 * ChatForge workspace — they need to hear ChatForge's voice reminding them
 * how to recover before the 7-day grace period ends. Stays ChatForge-branded.
 */
export const workspaceDeletionScheduledTemplate: EmailTemplate<WorkspaceDeletionScheduledVars> = {
  id: 'workspace-deletion-scheduled',
  subject: (v) => `Your ChatForge workspace "${v.tenantName}" is scheduled for deletion`,
  text: (v) =>
    [
      'Hi,',
      '',
      `Your ChatForge workspace "${v.tenantName}" was just deleted and is ` +
        `scheduled for permanent removal on ${v.purgeAtHuman}.`,
      '',
      "If you didn't mean to do this, log into the ChatForge dashboard within the next 7 days " +
        'and click Restore on the banner at the top of any page. After the 7-day grace period, ' +
        'the workspace and all its data (conversations, leads, API keys, knowledge documents) ' +
        'will be permanently deleted and cannot be recovered.',
      '',
      '— ChatForge',
    ].join('\n'),
  html: (v) => {
    const tenant = escapeHtml(v.tenantName);
    const purge = escapeHtml(v.purgeAtHuman);
    return [
      '<p>Hi,</p>',
      `<p>Your ChatForge workspace "<strong>${tenant}</strong>" was just deleted and is scheduled for permanent removal on <strong>${purge}</strong>.</p>`,
      "<p>If you didn't mean to do this, log into the ChatForge dashboard within the next 7 days and click <strong>Restore</strong> on the banner at the top of any page. After the 7-day grace period, the workspace and all its data (conversations, leads, API keys, knowledge documents) will be permanently deleted and cannot be recovered.</p>",
      '<p>— ChatForge</p>',
    ].join('\n');
  },
};
