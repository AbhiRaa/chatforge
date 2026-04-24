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

interface AcceptResponse {
  accessToken: string;
  refreshToken: string;
  user: { id: string; email: string; name: string; role: string; tenantId: string };
  tenant: { id: string; name: string; slug: string };
}

export function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [validationError, setValidationError] = useState('');

  const mutation = useMutation<AcceptResponse, Error, { token: string; name: string; password: string }>({
    mutationFn: async (payload) => {
      const { data } = await api.post<AcceptResponse>('/auth/accept-invite', payload);
      return data;
    },
    onSuccess: (data) => {
      // Same shape as login/register: persist tokens + user then route into
      // the authenticated shell. The AuthProvider reads user from localStorage
      // at mount, so a hard reload picks it up identically to login.
      localStorage.setItem('accessToken', data.accessToken);
      localStorage.setItem('refreshToken', data.refreshToken);
      localStorage.setItem('user', JSON.stringify(data.user));
      window.location.href = '/';
    },
  });

  const rules = checkPasswordRules(password);
  const canSubmit =
    !!token &&
    name.trim().length > 0 &&
    allRulesPass(rules) &&
    password === confirmPassword;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setValidationError('');
    if (!token) return;
    if (password !== confirmPassword) {
      setValidationError('Passwords do not match.');
      return;
    }
    mutation.mutate({ token, name: name.trim(), password });
  };

  if (!token) {
    return (
      <AuthLayout
        title="Invite link is invalid"
        subtitle="The link may have been revoked or used already."
        footer={
          <Link to="/login" className="text-fg hover:underline font-medium">
            ← Back to sign in
          </Link>
        }
      >
        <Alert variant="error" title="Missing invitation token">
          Ask the teammate who invited you to resend the invitation.
        </Alert>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Accept your invitation"
      subtitle="Set a name and password to join the workspace."
      footer={
        <Link to="/login" className="text-fg hover:underline font-medium">
          Already have an account? Sign in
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
            {extractErrorMessage(mutation.error)}
          </Alert>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="text-[12.5px] text-fg-muted">Display name</label>
          <input
            className="input mt-1"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
            autoComplete="name"
            required
            maxLength={120}
          />
        </div>

        <div>
          <label className="text-[12.5px] text-fg-muted">Password</label>
          <input
            className="input mt-1"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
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
          <label className="text-[12.5px] text-fg-muted">Confirm password</label>
          <input
            className="input mt-1"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter the password"
            autoComplete="new-password"
            required
            minLength={12}
          />
          {confirmPassword.length > 0 && confirmPassword !== password && (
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
          {mutation.isPending ? 'Joining…' : 'Join workspace'}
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

function extractErrorMessage(err: unknown): string {
  return (
    (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
    (err as Error)?.message ??
    'Could not accept this invitation. It may have expired or been revoked.'
  );
}
