import { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  RadioCard,
  FeaturePreviewCallout,
} from '../ui/index.js';

export type InviteRole = 'admin' | 'member' | 'viewer';

export interface InvitePayload {
  emails: string[];
  role: InviteRole;
  note: string;
}

interface InviteTeammateModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: InvitePayload) => void;
  loading?: boolean;
  error?: string | null;
}

export function InviteTeammateModal({
  open,
  onClose,
  onSubmit,
  loading = false,
  error = null,
}: InviteTeammateModalProps) {
  const [emails, setEmails] = useState('');
  const [role, setRole] = useState<InviteRole>('member');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!open) {
      setEmails('');
      setRole('member');
      setNote('');
    }
  }, [open]);

  const parsedEmails = emails
    .split(/[,\s\n]+/)
    .map((e) => e.trim())
    .filter((e) => /.+@.+\..+/.test(e));
  // Backend endpoint for team invites (POST /admin/members) ships in v1.1 per
  // TODO-202. Keep the form usable for demoing / prioritization, but block
  // submit so no fake success can fire.
  const canSubmit = false;

  return (
    <ModalShell open={open} onClose={onClose} size="default" labelledBy="invite-title">
      <ModalHeader
        icon={<UserPlus size={16} />}
        kind={null}
        title="Invite teammates"
        subtitle="Add people to this workspace."
        titleId="invite-title"
      />
      <ModalBody>
        <FeaturePreviewCallout>
          Team invites ship in v1.1. You can still draft an invite — the form
          stays usable so you can preview the flow and tell us which roles to
          prioritize.
        </FeaturePreviewCallout>
        <div className="field">
          <label htmlFor="invite-emails">Email addresses</label>
          <textarea
            id="invite-emails"
            className="input"
            rows={3}
            value={emails}
            onChange={(e) => setEmails(e.target.value)}
            placeholder="one@example.com, two@example.com"
            autoFocus
          />
          <div className="hint mono tnum">
            {parsedEmails.length} valid email{parsedEmails.length === 1 ? '' : 's'} detected
          </div>
        </div>

        <div className="field">
          <label>Role</label>
          <div className="flex flex-col gap-2">
            <RadioCard
              selected={role === 'admin'}
              onClick={() => setRole('admin')}
              title="Admin"
              subtitle="Full access including billing and danger zone"
            />
            <RadioCard
              selected={role === 'member'}
              onClick={() => setRole('member')}
              title="Member"
              subtitle="Can manage content, leads, and integrations"
            />
            <RadioCard
              selected={role === 'viewer'}
              onClick={() => setRole('viewer')}
              title="Viewer"
              subtitle="Read-only access"
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="invite-note">
            Personal note{' '}
            <span className="text-[11.5px]" style={{ color: 'var(--fg-subtle)' }}>
              · optional
            </span>
          </label>
          <textarea
            id="invite-note"
            className="input"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Welcome the team with a short line…"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-md px-3 py-2 text-[12.5px]"
            style={{ background: 'var(--danger-weak)', color: 'var(--danger)' }}
          >
            {error}
          </div>
        )}
      </ModalBody>
      <ModalFooter
        primaryLabel="Send invites"
        onPrimary={() => onSubmit({ emails: parsedEmails, role, note })}
        onCancel={onClose}
        primaryDisabled={!canSubmit}
        primaryLoading={loading}
      />
    </ModalShell>
  );
}
