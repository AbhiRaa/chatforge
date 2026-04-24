import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { api } from '../../api/client.js';
import { useAuth } from '../../hooks/use-auth.js';
import { useToast } from '../ui/index.js';

interface DeletionStatus {
  deletedAt: string | null;
  purgeAt: string | null;
}

/**
 * Sticky banner that appears on every dashboard page while the tenant is in
 * its 7-day soft-deleted grace period. Only the owner can click Restore —
 * non-owners should already be logged out by the softDelete service, but
 * we render the banner defensively for any stray admin session that still
 * holds a valid access token until its 15-min expiry.
 */
export function DeletionBanner() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const tenantId = user?.tenantId;

  const { data } = useQuery<DeletionStatus>({
    queryKey: ['tenant-deletion-status', tenantId],
    queryFn: () =>
      api.get(`/tenants/${tenantId}/deletion-status`).then((r) => r.data),
    enabled: !!tenantId,
    // Refresh occasionally so the countdown stays fresh; cheap query.
    refetchInterval: 60_000,
  });

  const restoreMutation = useMutation({
    mutationFn: () =>
      api.post(`/tenants/${tenantId}/restore`).then((r) => r.data),
    onSuccess: () => {
      toast.success('Workspace restored');
      queryClient.invalidateQueries();
    },
    onError: (err: unknown) => {
      const message =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Failed to restore workspace';
      toast.error(message);
    },
  });

  if (!data?.deletedAt || !data?.purgeAt) return null;

  const purgeDate = new Date(data.purgeAt);
  const msLeft = purgeDate.getTime() - Date.now();
  const daysLeft = Math.max(0, Math.ceil(msLeft / (24 * 60 * 60 * 1000)));
  const canRestore = user?.role === 'owner';

  return (
    <div
      role="alert"
      className="flex items-center gap-3 px-6 py-3 border-b"
      style={{
        background: 'var(--danger-weak)',
        borderColor: 'var(--danger)',
        color: 'var(--danger)',
      }}
    >
      <AlertTriangle size={16} className="shrink-0" />
      <div className="flex-1 min-w-0 text-[13px]">
        <strong>Workspace scheduled for deletion.</strong>{' '}
        <span className="text-[12.5px]">
          Permanent deletion on{' '}
          <span className="mono tnum">{purgeDate.toLocaleString()}</span>
          {daysLeft > 0 ? ` · ${daysLeft} day${daysLeft === 1 ? '' : 's'} left` : ' · purging soon'}
          .
        </span>
      </div>
      {canRestore ? (
        <button
          type="button"
          className="btn btn-ghost shrink-0"
          onClick={() => restoreMutation.mutate()}
          disabled={restoreMutation.isPending}
          style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}
        >
          <RotateCcw size={14} />
          {restoreMutation.isPending ? 'Restoring…' : 'Restore now'}
        </button>
      ) : (
        <span className="text-[12px] opacity-80 shrink-0">
          Only the owner can restore.
        </span>
      )}
    </div>
  );
}
