import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { MessageSquare } from 'lucide-react';
import { Input, Button } from '../components/ui/index.js';
import { api } from '../api/client.js';

export function ForgotPasswordPage() {
  const [tenantSlug, setTenantSlug] = useState('');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);

  const mutation = useMutation({
    mutationFn: async (payload: { email: string; tenantSlug: string }) => {
      const { data } = await api.post('/auth/forgot-password', payload);
      return data as { message: string };
    },
    onSuccess: () => {
      setSent(true);
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    mutation.mutate({ email, tenantSlug });
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-indigo-600 text-white mb-4">
            <MessageSquare size={24} />
          </div>
          <h1 className="text-2xl font-bold text-gray-900">ChatForge</h1>
          <p className="text-gray-500 mt-1">Admin Dashboard</p>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-8">
          <h2 className="text-lg font-semibold text-gray-900 mb-2">
            Reset your password
          </h2>
          <p className="text-sm text-gray-500 mb-6">
            Enter your email and tenant slug. If an account exists, we'll send a
            reset link.
          </p>

          {sent ? (
            <div className="p-3 rounded-lg bg-green-50 border border-green-200 text-green-700 text-sm">
              If the email is registered, a reset link has been sent. Check your
              inbox.
            </div>
          ) : (
            <>
              {mutation.isError && (
                <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
                  {mutation.error instanceof Error
                    ? mutation.error.message
                    : 'Something went wrong. Please try again.'}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <Input
                  label="Tenant"
                  type="text"
                  value={tenantSlug}
                  onChange={(e) => setTenantSlug(e.target.value)}
                  placeholder="e.g. surgical-shoppe"
                  required
                />

                <Input
                  label="Email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                />

                <Button
                  type="submit"
                  loading={mutation.isPending}
                  className="w-full"
                  size="lg"
                >
                  Send Reset Link
                </Button>
              </form>
            </>
          )}

          <div className="mt-6 text-center">
            <a
              href="/login"
              className="text-sm text-indigo-600 hover:text-indigo-500"
            >
              Back to login
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
