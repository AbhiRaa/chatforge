import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api/client.js';
import { AuthLayout } from '../components/AuthLayout.js';
import { Alert, Button, Input } from '../components/ui/index.js';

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
      subtitle="Enter your email and tenant. If an account exists, we'll send a reset link."
      footer={
        <Link to="/login" className="text-indigo-600 hover:text-indigo-500 font-medium">
          Back to sign in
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

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Tenant"
              type="text"
              value={tenantSlug}
              onChange={(e) => setTenantSlug(e.target.value)}
              placeholder="e.g. surgical-shoppe"
              autoComplete="organization"
              required
            />

            <Input
              label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              required
            />

            <Button
              type="submit"
              loading={mutation.isPending}
              className="w-full"
              size="lg"
            >
              Send reset link
            </Button>
          </form>
        </>
      )}
    </AuthLayout>
  );
}
