import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api/client.js';
import { AuthLayout } from '../components/AuthLayout.js';
import { Alert, Button, Input } from '../components/ui/index.js';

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
        footer={
          <Link to="/login" className="text-indigo-600 hover:text-indigo-500 font-medium">
            Back to sign in
          </Link>
        }
      >
        <Alert variant="error" title="Invalid or missing reset token">
          The link may have expired or been used already.{' '}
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
          <Link to="/login" className="text-indigo-600 hover:text-indigo-500 font-medium">
            Go to sign in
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
      subtitle="Pick something you haven't used before."
      footer={
        <Link to="/login" className="text-indigo-600 hover:text-indigo-500 font-medium">
          Back to sign in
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

      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="New password"
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          placeholder="Min. 8 characters"
          autoComplete="new-password"
          required
          minLength={8}
        />

        <Input
          label="Confirm new password"
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          placeholder="Re-enter the new password"
          autoComplete="new-password"
          required
          minLength={8}
        />

        <Button type="submit" loading={mutation.isPending} className="w-full" size="lg">
          Reset password
        </Button>
      </form>
    </AuthLayout>
  );
}
