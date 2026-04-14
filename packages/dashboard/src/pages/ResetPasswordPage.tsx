import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { MessageSquare } from 'lucide-react';
import { Input, Button } from '../components/ui/index.js';
import { api } from '../api/client.js';

export function ResetPasswordPage() {
  const token = new URLSearchParams(window.location.search).get('token');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [validationError, setValidationError] = useState('');
  const [success, setSuccess] = useState(false);

  const mutation = useMutation({
    mutationFn: async (payload: { token: string; newPassword: string }) => {
      const { data } = await api.post('/auth/reset-password', payload);
      return data as { message: string };
    },
    onSuccess: () => {
      setSuccess(true);
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setValidationError('');

    if (newPassword !== confirmPassword) {
      setValidationError('Passwords do not match.');
      return;
    }

    mutation.mutate({ token: token!, newPassword });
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
          {!token ? (
            <>
              <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
                Invalid or missing reset token.
              </div>
              <div className="text-center">
                <a
                  href="/forgot-password"
                  className="text-sm text-indigo-600 hover:text-indigo-500"
                >
                  Request a new reset link
                </a>
              </div>
            </>
          ) : success ? (
            <>
              <div className="p-3 rounded-lg bg-green-50 border border-green-200 text-green-700 text-sm">
                Password has been reset successfully.
              </div>
              <div className="mt-6 text-center">
                <a
                  href="/login"
                  className="text-sm text-indigo-600 hover:text-indigo-500"
                >
                  Go to login
                </a>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-lg font-semibold text-gray-900 mb-6">
                Set new password
              </h2>

              {validationError && (
                <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
                  {validationError}
                </div>
              )}

              {mutation.isError && (
                <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
                  {mutation.error instanceof Error
                    ? mutation.error.message
                    : 'Token expired or invalid.'}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <Input
                  label="New Password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min. 8 characters"
                  required
                  minLength={8}
                />

                <Input
                  label="Confirm Password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  required
                  minLength={8}
                />

                <Button
                  type="submit"
                  loading={mutation.isPending}
                  className="w-full"
                  size="lg"
                >
                  Reset Password
                </Button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
