import { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  RadioCard,
} from '../ui/index.js';

export type InviteRole = 'admin' | 'member' | 'viewer';

export interface InvitePayload {
  email: string;
  role: InviteRole;
}

interface InviteTeammateModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: InvitePayload) => void;
  loading?: boolean;
  error?: string | null;
  /** When owner isn't the actor, Admin cards get disabled with inline copy.
   *  Owner is inviter-only for admins per the role-hierarchy rules. */
  actorRole?: 'owner' | 'admin' | 'member' | 'viewer';
}

export function InviteTeammateModal({
  open,
  onClose,
  onSubmit,
  loading = false,
  error = null,
  actorRole = 'owner',
}: InviteTeammateModalProps) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('member');

  useEffect(() => {
    if (!open) {
      setEmail('');
      setRole('member');
    }
  }, [open]);

  const trimmed = email.trim();
  const emailError =
    trimmed.length === 0
      ? undefined
      : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)
        ? undefined
        : 'Enter a valid email address';

  const canInviteAdmin = actorRole === 'owner';
  const canSubmit = trimmed.length > 0 && !emailError && !loading;

  return (
    <ModalShell open={open} onClose={onClose} size="default" labelledBy="invite-title">
      <ModalHeader
        icon={<UserPlus size={16} />}
        kind={null}
        title="Invite teammate"
        subtitle="They'll receive an email with a link to set their password."
        titleId="invite-title"
      />
      <ModalBody>
        <div className="field">
          <label htmlFor="invite-email">Email address</label>
          <input
            id="invite-email"
            type="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="teammate@example.com"
            autoFocus
            autoComplete="off"
          />
          {emailError && (
            <p className="text-[11.5px] mt-1" style={{ color: 'var(--danger)' }}>
              {emailError}
            </p>
          )}
        </div>

        <div className="field">
          <label>Role</label>
          <div className="flex flex-col gap-2">
            <RadioCard
              selected={role === 'admin' && canInviteAdmin}
              onClick={() => canInviteAdmin && setRole('admin')}
              title="Admin"
              subtitle={
                canInviteAdmin
                  ? 'Full access except billing and workspace deletion.'
                  : 'Only the workspace owner can invite new admins.'
              }
              disabled={!canInviteAdmin}
            />
            <RadioCard
              selected={role === 'member'}
              onClick={() => setRole('member')}
              title="Member"
              subtitle="Manage knowledge, leads, and day-to-day operations."
            />
            <RadioCard
              selected={role === 'viewer'}
              onClick={() => setRole('viewer')}
              title="Viewer"
              subtitle="Read-only access to dashboards and reports."
            />
          </div>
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
        primaryLabel="Send invite"
        onPrimary={() => onSubmit({ email: trimmed, role })}
        onCancel={onClose}
        primaryDisabled={!canSubmit}
        primaryLoading={loading}
      />
    </ModalShell>
  );
}
