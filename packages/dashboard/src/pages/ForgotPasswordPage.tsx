import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api/client.js';
import { AuthLayout } from '../components/AuthLayout.js';
import { Alert } from '../components/ui/index.js';

export function ForgotPasswordPage() {
  const [tenantSlug, setTenantSlug] = useState('');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);

  const mutation = useMutation({
    mutationFn: async (payload: { email: string; tenantSlug: string }) => {
      const { data } = await api.post('/auth/forgot-password', payload);
      return data as { message: string };
    },
    onSuccess: () => setSent(true),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    mutation.mutate({ email, tenantSlug });
  };

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Enter your email and workspace. We'll send you a link if an account exists."
      footer={
        <Link to="/login" className="text-fg hover:underline font-medium">
          ← Back to sign in
        </Link>
      }
    >
      {sent ? (
        <Alert variant="success" title="Check your inbox">
          If the email is registered, a reset link has been sent. The link expires in 1 hour.
        </Alert>
      ) : (
        <>
          {mutation.isError && (
            <div className="mb-4">
              <Alert variant="error">
                {mutation.error instanceof Error
                  ? mutation.error.message
                  : 'Something went wrong. Please try again.'}
              </Alert>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className="text-[12.5px] text-fg-muted">Workspace</label>
              <input
                className="input mt-1"
                type="text"
                value={tenantSlug}
                onChange={(e) => setTenantSlug(e.target.value)}
                placeholder="e.g. surgical-shoppe"
                autoComplete="organization"
                required
              />
            </div>

            <div>
              <label className="text-[12.5px] text-fg-muted">Email</label>
              <input
                className="input mt-1"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary w-full justify-center h-10"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? 'Sending…' : 'Send reset link'}
            </button>
          </form>
        </>
      )}
    </AuthLayout>
  );
}
