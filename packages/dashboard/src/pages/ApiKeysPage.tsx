import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  RefreshCw,
  Trash2,
  Copy,
  Check,
  Pencil,
  AlertTriangle,
  AlertCircle,
  PauseCircle,
  KeyRound,
} from 'lucide-react';
import { api } from '../api/client.js';
import {
  Button,
  Modal,
  Input,
  LoadingSkeleton,
  useToast,
  ImpactRow,
  SectionHeader,
} from '../components/ui/index.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { CreateApiKeyModal } from '../components/modals/CreateApiKeyModal.js';
import { RevealKeyModal } from '../components/modals/RevealKeyModal.js';
import { RevokeKeyModal } from '../components/modals/RevokeKeyModal.js';
import { formatDate, formatRelative } from '../lib/format.js';

interface ApiKeyRecord {
  id: string;
  tenantId: string;
  type: 'publishable' | 'secret';
  keyPrefix: string;
  label: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

interface CreateKeyResponse {
  id: string;
  type: 'publishable' | 'secret';
  keyPrefix: string;
  label: string | null;
  key: string;
}

type KeyType = 'publishable' | 'secret';

interface RevealContext {
  plaintext: string;
  label: string | null;
}

const STALE_DAYS = 90;
const NEW_DAYS = 7;
const LABEL_MAX = 64;

function keyStatus(k: ApiKeyRecord): { chip: string; label: string; tooltip?: string } {
  const now = Date.now();
  if (k.lastUsedAt) {
    const days = (now - new Date(k.lastUsedAt).getTime()) / 86_400_000;
    if (days > STALE_DAYS) {
      return {
        chip: 'chip chip-warn',
        label: 'stale',
        tooltip: `Not used in ${Math.floor(days)} days — consider revoking`,
      };
    }
    return { chip: 'chip chip-success', label: 'active' };
  }
  const createdDays = (now - new Date(k.createdAt).getTime()) / 86_400_000;
  if (createdDays < NEW_DAYS) return { chip: 'chip chip-accent', label: 'new' };
  return { chip: 'chip', label: 'unused' };
}

function typeChip(type: KeyType): { cls: string; label: string } {
  return type === 'secret'
    ? { cls: 'chip chip-danger', label: 'secret' }
    : { cls: 'chip chip-success', label: 'publishable' };
}

export function ApiKeysPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [reveal, setReveal] = useState<RevealContext | null>(null);
  const [rotateTarget, setRotateTarget] = useState<ApiKeyRecord | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyRecord | null>(null);
  const [renameTarget, setRenameTarget] = useState<ApiKeyRecord | null>(null);

  const {
    data: apiKeys,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<ApiKeyRecord[]>({
    queryKey: ['api-keys'],
    queryFn: () => api.get('/admin/api-keys').then((r) => r.data),
  });

  const createMutation = useMutation<CreateKeyResponse, Error, { type: KeyType; label?: string }>(
    {
      mutationFn: (body) => api.post('/admin/api-keys', body).then((r) => r.data),
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: ['api-keys'] });
        setShowCreateModal(false);
        setReveal({
          plaintext: data.key,
          label: data.label,
        });
      },
    },
  );

  const rotateMutation = useMutation<CreateKeyResponse, Error, string>({
    mutationFn: (id) => api.post(`/admin/api-keys/${id}/rotate`).then((r) => r.data),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      setRotateTarget(null);
      setReveal({
        plaintext: data.key,
        label: data.label,
      });
    },
  });

  const revokeMutation = useMutation<unknown, Error, string>({
    mutationFn: (id) => api.delete(`/admin/api-keys/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      setRevokeTarget(null);
      toast.success('API key revoked');
    },
  });

  const renameMutation = useMutation<
    ApiKeyRecord,
    Error,
    { id: string; label: string | null }
  >({
    mutationFn: ({ id, label }) =>
      api.patch(`/admin/api-keys/${id}`, { label }).then((r) => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      setRenameTarget(null);
      toast.success('Label updated');
    },
  });

  return (
    <div className="cf-page">
      <SectionHeader
        kicker="Admin"
        title="API Keys"
        subtitle="Publishable keys for your widget · secret keys for server-to-server"
        actions={
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowCreateModal(true)}
          >
            <Plus size={14} /> Create key
          </button>
        }
      />

      <div className="px-8 py-6 space-y-6">
        {/* Warning banner */}
        <section
          className="cf-card p-5 flex items-start gap-3"
          style={{ borderColor: 'var(--accent)', background: 'var(--accent-weak)' }}
        >
          <div className="mt-0.5 w-7 h-7 rounded-md grid place-items-center text-accent-ink bg-bg-elev border border-line shrink-0">
            !
          </div>
          <div className="flex-1">
            <div className="text-[13.5px] font-medium text-accent-ink">
              Secret keys are shown only once at creation
            </div>
            <div className="text-[12.5px] text-accent-ink opacity-80">
              Store them in a password manager or environment variables. Rotate stale keys
              every 90 days.
            </div>
          </div>
        </section>

        {isLoading && <LoadingSkeleton variant="table" />}

        {isError && (
          <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
        )}

        {!isLoading && !isError && apiKeys && apiKeys.length === 0 && (
          <div className="cf-card py-16 text-center">
            <p className="text-[14px] font-medium text-fg">No API keys yet</p>
            <p className="text-[12.5px] text-fg-muted mt-1">
              Create your first publishable key to embed the widget, or a secret key for
              server-to-server calls.
            </p>
            <button
              type="button"
              className="btn btn-primary mt-4"
              onClick={() => setShowCreateModal(true)}
            >
              <Plus size={14} /> Create key
            </button>
          </div>
        )}

        {!isLoading && !isError && apiKeys && apiKeys.length > 0 && (
          <div className="cf-card overflow-hidden">
            <table className="w-full text-[13px]">
              <thead className="bg-bg-sunken">
                <tr className="text-[10.5px] mono uppercase tracking-wider text-fg-subtle">
                  <th className="text-left font-normal px-5 py-2.5">Label</th>
                  <th className="text-left font-normal py-2.5">Key</th>
                  <th className="text-left font-normal py-2.5">Type</th>
                  <th className="text-left font-normal py-2.5">Status</th>
                  <th className="text-right font-normal py-2.5">Last used</th>
                  <th className="text-right font-normal px-5 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {apiKeys.map((apiKey) => {
                  const status = keyStatus(apiKey);
                  const type = typeChip(apiKey.type);
                  return (
                    <tr key={apiKey.id} className="hover:bg-bg-sunken">
                      <td className="px-5 py-3 text-fg">
                        {apiKey.label ? (
                          apiKey.label
                        ) : (
                          <span className="text-fg-subtle italic">Untitled</span>
                        )}
                      </td>
                      <td className="py-3">
                        <KeyCell value={apiKey.keyPrefix} />
                      </td>
                      <td className="py-3">
                        <span className={type.cls}>{type.label}</span>
                      </td>
                      <td className="py-3">
                        <span className={status.chip} title={status.tooltip}>
                          {status.label}
                        </span>
                      </td>
                      <td className="py-3 text-right mono tnum text-[11.5px] text-fg-subtle whitespace-nowrap">
                        {apiKey.lastUsedAt ? formatRelative(apiKey.lastUsedAt) : 'Never'}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <IconButton
                            onClick={() => setRenameTarget(apiKey)}
                            label="Rename"
                          >
                            <Pencil size={14} />
                          </IconButton>
                          <IconButton
                            onClick={() => setRotateTarget(apiKey)}
                            label="Rotate"
                          >
                            <RefreshCw size={14} />
                          </IconButton>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            style={{ color: 'var(--danger)' }}
                            onClick={() => setRevokeTarget(apiKey)}
                          >
                            <Trash2 size={12} /> Revoke
                          </button>
                        </div>
                        <div className="text-[11px] text-fg-subtle text-right mt-1">
                          Created {formatDate(apiKey.createdAt)}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <CreateApiKeyModal
        open={showCreateModal}
        onClose={() => {
          setShowCreateModal(false);
          createMutation.reset();
        }}
        onSubmit={(payload) => {
          createMutation.mutate({ type: payload.type, label: payload.label });
        }}
        loading={createMutation.isPending}
        error={extractErrorMessage(createMutation.error)}
      />

      <RevealKeyModal
        open={!!reveal}
        onClose={() => setReveal(null)}
        plaintextKey={reveal?.plaintext ?? ''}
        keyLabel={reveal?.label ?? null}
      />

      <RenameKeyModal
        target={renameTarget}
        onClose={() => {
          setRenameTarget(null);
          renameMutation.reset();
        }}
        onSubmit={(label) =>
          renameTarget && renameMutation.mutate({ id: renameTarget.id, label })
        }
        submitting={renameMutation.isPending}
        error={renameMutation.error}
      />

      <RotateKeyModal
        target={rotateTarget}
        onClose={() => {
          setRotateTarget(null);
          rotateMutation.reset();
        }}
        onConfirm={() => rotateTarget && rotateMutation.mutate(rotateTarget.id)}
        submitting={rotateMutation.isPending}
        error={rotateMutation.error}
      />

      <RevokeKeyModal
        open={!!revokeTarget}
        onClose={() => {
          setRevokeTarget(null);
          revokeMutation.reset();
        }}
        onConfirm={() => revokeTarget && revokeMutation.mutate(revokeTarget.id)}
        keyLabel={revokeTarget?.label ?? 'Untitled'}
        keyPrefix={revokeTarget?.keyPrefix ?? ''}
        loading={revokeMutation.isPending}
      />
    </div>
  );
}

function extractErrorMessage(err: Error | null | undefined): string | null {
  if (!err) return null;
  const resp = (err as unknown as { response?: { data?: { error?: string } } }).response;
  return resp?.data?.error ?? err.message ?? 'Something went wrong';
}

function KeyCell({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  const preview = value.length > 12 ? `${value.slice(0, 8)}…` : value;
  return (
    <span className="inline-flex items-center gap-1.5 mono text-[11.5px]">
      <code className="bg-bg-sunken border border-line px-1.5 py-0.5 rounded text-fg-muted">
        {preview}
      </code>
      <button
        type="button"
        className="p-1 rounded text-fg-subtle hover:text-fg hover:bg-bg-sunken"
        onClick={copy}
        aria-label={`Copy ${value}`}
        title={copied ? 'Copied' : 'Copy prefix'}
      >
        {copied ? (
          <Check size={12} className="text-[color:var(--success)]" />
        ) : (
          <Copy size={12} />
        )}
      </button>
    </span>
  );
}

function IconButton({
  onClick,
  label,
  children,
}: {
  onClick: () => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="p-1.5 text-fg-subtle hover:text-fg hover:bg-bg-sunken rounded"
      title={label}
      aria-label={label}
    >
      {children}
    </button>
  );
}

interface RenameKeyModalProps {
  target: ApiKeyRecord | null;
  onClose: () => void;
  onSubmit: (label: string | null) => void;
  submitting: boolean;
  error: Error | null;
}

function RenameKeyModal({ target, onClose, onSubmit, submitting, error }: RenameKeyModalProps) {
  const [draft, setDraft] = useState('');

  useEffect(() => {
    setDraft(target?.label ?? '');
  }, [target]);

  if (!target) {
    return <Modal open={false} onClose={onClose} title="Rename Key" children={null} />;
  }

  const trimmed = draft.trim();
  const currentLabel = target.label ?? '';
  const noop = trimmed === currentLabel.trim();

  return (
    <Modal
      open={!!target}
      onClose={onClose}
      title="Rename Key"
      footer={
        <div className="flex items-center justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            onClick={() => onSubmit(trimmed.length > 0 ? trimmed : null)}
            loading={submitting}
            disabled={noop || submitting}
          >
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="text-xs text-fg-muted">
          Key prefix:{' '}
          <code className="bg-bg-sunken border border-line px-1.5 py-0.5 rounded text-fg mono">
            {target.keyPrefix}…
          </code>
        </div>
        <Input
          label="Label"
          placeholder="e.g. Production Widget"
          value={draft}
          onChange={(e) => setDraft(e.target.value.slice(0, LABEL_MAX))}
          maxLength={LABEL_MAX}
        />
        <div className="text-xs text-fg-subtle text-right">
          {draft.length}/{LABEL_MAX}
        </div>
        <InlineError error={error} fallback="Failed to rename key" />
      </div>
    </Modal>
  );
}

interface RotateKeyModalProps {
  target: ApiKeyRecord | null;
  onClose: () => void;
  onConfirm: () => void;
  submitting: boolean;
  error: Error | null;
}

function RotateKeyModal({ target, onClose, onConfirm, submitting, error }: RotateKeyModalProps) {
  return (
    <Modal
      open={!!target}
      onClose={onClose}
      title="Rotate API Key"
      footer={
        <div className="flex items-center justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={onConfirm} loading={submitting}>
            Rotate
          </Button>
        </div>
      }
    >
      {target && (
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
              style={{ background: 'var(--warning-weak)' }}
            >
              <AlertTriangle size={20} style={{ color: 'var(--warning)' }} />
            </div>
            <div className="min-w-0">
              <p className="text-sm text-fg">
                Rotate <strong>{target.label || 'Untitled'}</strong>{' '}
                <code className="text-xs bg-bg-sunken px-1 py-0.5 rounded text-fg-muted mono">
                  {target.keyPrefix}…
                </code>
                ?
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-line divide-y divide-line">
            <ImpactRow
              icon={<PauseCircle size={16} style={{ color: 'var(--warning)' }} />}
              iconBg="bg-bg-sunken"
              title="The current key stops working immediately"
              detail="All existing requests using this key will start failing."
            />
            <ImpactRow
              icon={<KeyRound size={16} style={{ color: 'var(--accent)' }} />}
              iconBg="bg-bg-sunken"
              title="A new key is generated with the same type and label"
              detail="You'll see the new plaintext once — copy it before closing."
            />
            <ImpactRow
              icon={<AlertCircle size={16} style={{ color: 'var(--danger)' }} />}
              iconBg="bg-bg-sunken"
              title="Update anywhere you've pasted this key"
              detail="Embeds and server calls will fail until you swap them."
            />
          </div>

          <InlineError error={error} fallback="Failed to rotate key" />
        </div>
      )}
    </Modal>
  );
}

function InlineError({ error, fallback }: { error: Error | null; fallback: string }) {
  if (!error) return null;
  const msg =
    (error as unknown as { response?: { data?: { error?: string } } }).response?.data?.error ??
    error.message ??
    fallback;
  return (
    <div
      className="flex items-start gap-2 rounded-lg px-3 py-2 text-sm"
      style={{ background: 'var(--danger-weak)', color: 'var(--danger)' }}
    >
      <AlertCircle size={16} className="shrink-0 mt-0.5" />
      <div>{msg}</div>
    </div>
  );
}

