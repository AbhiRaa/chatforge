import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { api } from '../api/client.js';
import { Alert, Button, Input, Modal, useToast } from './ui/index.js';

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
  const [clientError, setClientError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const reset = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setClientError(null);
    setServerError(null);
  };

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

  const handleClose = () => {
    if (mutation.isPending) return;
    reset();
    onClose();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setClientError(null);
    setServerError(null);

    if (newPassword.length < 8) {
      setClientError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setClientError('New passwords do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setClientError('New password must be different from the current password.');
      return;
    }

    mutation.mutate({ currentPassword, newPassword });
  };

  return (
    <Modal open={open} onClose={handleClose} title="Change password">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/50 p-3">
          <KeyRound size={18} className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <p className="text-sm text-gray-700">
            Changing your password signs you out of all other devices. Your current session
            will stay active until it naturally expires.
          </p>
        </div>

        {clientError && <Alert variant="error">{clientError}</Alert>}
        {serverError && <Alert variant="error">{serverError}</Alert>}

        <Input
          label="Current password"
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          autoComplete="current-password"
          required
        />

        <Input
          label="New password"
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          autoComplete="new-password"
          placeholder="At least 8 characters"
          required
          minLength={8}
        />

        <Input
          label="Confirm new password"
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          autoComplete="new-password"
          required
          minLength={8}
        />

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="secondary"
            onClick={handleClose}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            loading={mutation.isPending}
            disabled={!currentPassword || !newPassword || !confirmPassword}
          >
            Update password
          </Button>
        </div>
      </form>
    </Modal>
  );
}
