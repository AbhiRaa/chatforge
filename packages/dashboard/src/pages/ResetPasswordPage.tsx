import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { api } from '../api/client.js';
import { AuthLayout } from '../components/AuthLayout.js';
import { Alert } from '../components/ui/index.js';
import {
  allRulesPass,
  checkPasswordRules,
  PASSWORD_RULE_LABELS,
} from '../lib/password-rules.js';

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [validationError, setValidationError] = useState('');
  const [success, setSuccess] = useState(false);

  const mutation = useMutation({
    mutationFn: async (payload: { token: string; newPassword: string }) => {
      const { data } = await api.post('/auth/reset-password', payload);
      return data as { message: string };
    },
    onSuccess: () => setSuccess(true),
  });

  const rules = checkPasswordRules(newPassword);
  const canSubmit =
    allRulesPass(rules) && newPassword === confirmPassword && !!token;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setValidationError('');
    if (newPassword !== confirmPassword) {
      setValidationError('Passwords do not match.');
      return;
    }
    if (!token) return;
    mutation.mutate({ token, newPassword });
  };

  if (!token) {
    return (
      <AuthLayout
        title="Reset link is invalid"
        subtitle="The link may have expired or been used already."
        footer={
          <Link to="/login" className="text-fg hover:underline font-medium">
            ← Back to sign in
          </Link>
        }
      >
        <Alert variant="error" title="Invalid or missing reset token">
          <Link
            to="/forgot-password"
            className="font-medium underline underline-offset-2"
          >
            Request a new reset link
          </Link>
          .
        </Alert>
      </AuthLayout>
    );
  }

  if (success) {
    return (
      <AuthLayout
        title="Password reset"
        footer={
          <Link to="/login" className="text-fg hover:underline font-medium">
            Go to sign in →
          </Link>
        }
      >
        <Alert variant="success" title="Password updated">
          Your password has been reset successfully. You can now sign in with the new password.
        </Alert>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Set a new password"
      subtitle="Choose something strong — we've got your back with a password manager."
      footer={
        <Link to="/login" className="text-fg hover:underline font-medium">
          ← Back to sign in
        </Link>
      }
    >
      {validationError && (
        <div className="mb-4">
          <Alert variant="error">{validationError}</Alert>
        </div>
      )}
      {mutation.isError && (
        <div className="mb-4">
          <Alert variant="error">
            {mutation.error instanceof Error
              ? mutation.error.message
              : 'Token expired or invalid.'}
          </Alert>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="text-[12.5px] text-fg-muted">New password</label>
          <input
            className="input mt-1"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Min. 12 characters"
            autoComplete="new-password"
            required
            minLength={12}
          />
          <ul className="text-[11.5px] mono text-fg-subtle space-y-1 mt-2">
            <Rule ok={rules.length}>{PASSWORD_RULE_LABELS.length}</Rule>
            <Rule ok={rules.lower}>{PASSWORD_RULE_LABELS.lower}</Rule>
            <Rule ok={rules.upper}>{PASSWORD_RULE_LABELS.upper}</Rule>
            <Rule ok={rules.number}>{PASSWORD_RULE_LABELS.number}</Rule>
            <Rule ok={rules.symbol}>{PASSWORD_RULE_LABELS.symbol}</Rule>
          </ul>
        </div>

        <div>
          <label className="text-[12.5px] text-fg-muted">Confirm new password</label>
          <input
            className="input mt-1"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter the new password"
            autoComplete="new-password"
            required
            minLength={12}
          />
          {confirmPassword.length > 0 && confirmPassword !== newPassword && (
            <p className="text-[11.5px] text-[color:var(--danger)] mt-1">
              Passwords do not match.
            </p>
          )}
        </div>

        <button
          type="submit"
          className="btn btn-primary w-full justify-center h-10"
          disabled={!canSubmit || mutation.isPending}
        >
          {mutation.isPending ? 'Updating…' : 'Update password'}
        </button>
      </form>
    </AuthLayout>
  );
}

function Rule({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <li className="flex items-center gap-1.5">
      {ok ? (
        <Check size={12} className="text-[color:var(--success)]" />
      ) : (
        <span className="text-fg-subtle">•</span>
      )}
      <span className={ok ? 'text-fg' : 'text-fg-subtle'}>{children}</span>
    </li>
  );
}
