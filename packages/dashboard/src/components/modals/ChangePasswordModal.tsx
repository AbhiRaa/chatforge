import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Lock, Check, X as XIcon } from 'lucide-react';
import { api } from '../../api/client.js';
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

function passwordRules(value: string) {
  return {
    length: value.length >= 12,
    number: /\d/.test(value),
    symbol: /[^A-Za-z0-9]/.test(value),
  };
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

  const rules = passwordRules(newPassword);
  const rulesMet = rules.length && rules.number && rules.symbol;
  const matches = newPassword.length > 0 && newPassword === confirmPassword;
  const canSubmit = currentPassword.length > 0 && rulesMet && matches && newPassword !== currentPassword;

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
        kind="accent"
        title="Change password"
        subtitle="You'll be signed out of other devices."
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
              <PasswordRule met={rules.length}>At least 12 characters</PasswordRule>
              <PasswordRule met={rules.number}>Contains a number</PasswordRule>
              <PasswordRule met={rules.symbol}>Contains a symbol</PasswordRule>
            </ul>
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

function PasswordRule({ met, children }: { met: boolean; children: React.ReactNode }) {
  return (
    <li
      className="flex items-center gap-2 text-[12px]"
      style={{ color: met ? 'var(--success)' : 'var(--fg-subtle)' }}
    >
      {met ? <Check size={12} /> : <XIcon size={12} />}
      <span>{children}</span>
    </li>
  );
}
