import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Lock, Check } from 'lucide-react';
import { api } from '../../api/client.js';
import {
  allRulesPass,
  checkPasswordRules,
  PASSWORD_RULE_LABELS,
} from '../../lib/password-rules.js';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  useToast,
} from '../ui/index.js';

interface ChangePasswordModalProps {
  open: boolean;
  onClose: () => void;
}

interface ApiError {
  response?: { data?: { error?: string; message?: string } };
  message?: string;
}

function extractError(err: unknown, fallback: string): string {
  const e = err as ApiError;
  return e?.response?.data?.error ?? e?.response?.data?.message ?? e?.message ?? fallback;
}

export function ChangePasswordModal({ open, onClose }: ChangePasswordModalProps) {
  const { toast } = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);

  const reset = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setServerError(null);
  };

  useEffect(() => {
    if (!open) reset();
  }, [open]);

  const mutation = useMutation({
    mutationFn: (payload: { currentPassword: string; newPassword: string }) =>
      api.post('/auth/change-password', payload).then((r) => r.data),
    onSuccess: () => {
      toast.success('Password updated');
      reset();
      onClose();
    },
    onError: (err: unknown) => {
      setServerError(extractError(err, 'Failed to change password'));
    },
  });

  const rules = checkPasswordRules(newPassword);
  const matches = newPassword.length > 0 && newPassword === confirmPassword;
  const canSubmit =
    currentPassword.length > 0 &&
    allRulesPass(rules) &&
    matches &&
    newPassword !== currentPassword;

  const submit = () => {
    if (!canSubmit || mutation.isPending) return;
    setServerError(null);
    mutation.mutate({ currentPassword, newPassword });
  };

  const close = () => {
    if (mutation.isPending) return;
    onClose();
  };

  return (
    <ModalShell open={open} onClose={close} size="sm" labelledBy="change-password-title">
      <ModalHeader
        icon={<Lock size={16} />}
        kind={null}
        title="Change password"
        subtitle="You'll stay signed in on this device."
        titleId="change-password-title"
      />
      <ModalBody>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="field">
            <label htmlFor="current-password">Current password</label>
            <input
              id="current-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="input"
              autoFocus
            />
          </div>

          <div className="field">
            <label htmlFor="new-password">New password</label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="input"
            />
            <ul className="mt-2 space-y-1">
              <PasswordRule met={rules.length}>{PASSWORD_RULE_LABELS.length}</PasswordRule>
              <PasswordRule met={rules.lower}>{PASSWORD_RULE_LABELS.lower}</PasswordRule>
              <PasswordRule met={rules.upper}>{PASSWORD_RULE_LABELS.upper}</PasswordRule>
              <PasswordRule met={rules.number}>{PASSWORD_RULE_LABELS.number}</PasswordRule>
              <PasswordRule met={rules.symbol}>{PASSWORD_RULE_LABELS.symbol}</PasswordRule>
            </ul>
            {newPassword.length > 0 && newPassword === currentPassword && (
              <div className="hint" style={{ color: 'var(--danger)' }}>
                New password must be different from current password
              </div>
            )}
          </div>

          <div className="field">
            <label htmlFor="confirm-password">Confirm new password</label>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="input"
            />
            {confirmPassword.length > 0 && !matches && (
              <div className="hint" style={{ color: 'var(--danger)' }}>
                Passwords do not match
              </div>
            )}
          </div>

          {serverError && (
            <div
              role="alert"
              className="mt-2 rounded-md px-3 py-2 text-[12.5px]"
              style={{ background: 'var(--danger-weak)', color: 'var(--danger)' }}
            >
              {serverError}
            </div>
          )}

          <button type="submit" className="hidden" aria-hidden />
        </form>
      </ModalBody>
      <ModalFooter
        primaryLabel="Update password"
        onPrimary={submit}
        onCancel={close}
        primaryDisabled={!canSubmit}
        primaryLoading={mutation.isPending}
      />
    </ModalShell>
  );
}

function PasswordRule({
  met,
  children,
}: {
  met: boolean;
  children: React.ReactNode;
}) {
  return (
    <li
      className="mono flex items-center gap-2 text-[11.5px]"
      style={{ color: met ? 'var(--success)' : 'var(--fg-subtle)' }}
    >
      {met ? (
        <Check size={12} />
      ) : (
        <span aria-hidden className="inline-block w-3 text-center leading-none">•</span>
      )}
      <span>{children}</span>
    </li>
  );
}
