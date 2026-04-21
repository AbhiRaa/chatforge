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
  KeyRound,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '../api/client.js';
import {
  LoadingSkeleton,
  useToast,
  ImpactRow,
  SectionHeader,
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Callout,
} from '../components/ui/index.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { CreateApiKeyModal } from '../components/modals/CreateApiKeyModal.js';
import { RevealKeyModal } from '../components/modals/RevealKeyModal.js';
import { RevokeKeyModal } from '../components/modals/RevokeKeyModal.js';
import { formatDate, formatRelative } from '../lib/format.js';
import { useAuth } from '../hooks/use-auth.js';
import { canManageTeam } from '../lib/role-helpers.js';

interface ApiKeyRecord {
  id: string;
  tenantId: string;
  type: 'publishable' | 'secret';
  keyPrefix: string;
  label: string | null;
  allowedOrigins: string[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

interface CreateKeyResponse {
  id: string;
  type: 'publishable' | 'secret';
  keyPrefix: string;
  label: string | null;
  allowedOrigins: string[];
  expiresAt: string | null;
  key: string;
}

type KeyType = 'publishable' | 'secret';
type ExpiryPreset = 'never' | '30d' | '90d' | '1y';

interface CreateKeyPayload {
  type: KeyType;
  label?: string;
  allowedOrigins: string[];
  expiry: ExpiryPreset;
}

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
  const { user } = useAuth();
  // API key lifecycle is admin+ on the server; hide affordances for member
  // and viewer so they don't see buttons that would 403.
  const canManageKeys = canManageTeam(user?.role);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [reveal, setReveal] = useState<RevealContext | null>(null);
  const [rotateTarget, setRotateTarget] = useState<ApiKeyRecord | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyRecord | null>(null);
  const [renameTarget, setRenameTarget] = useState<ApiKeyRecord | null>(null);
  const [editRestrictionsTarget, setEditRestrictionsTarget] = useState<ApiKeyRecord | null>(null);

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

  const createMutation = useMutation<CreateKeyResponse, Error, CreateKeyPayload>({
    mutationFn: (body) => api.post('/admin/api-keys', body).then((r) => r.data),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      setShowCreateModal(false);
      setReveal({
        plaintext: data.key,
        label: data.label,
      });
    },
  });

  const editRestrictionsMutation = useMutation<
    ApiKeyRecord,
    Error,
    { id: string; allowedOrigins?: string[]; expiry?: ExpiryPreset }
  >({
    mutationFn: ({ id, ...body }) =>
      api.patch(`/admin/api-keys/${id}`, body).then((r) => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      setEditRestrictionsTarget(null);
      toast.success('Restrictions updated');
    },
  });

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
            disabled={!canManageKeys}
            title={!canManageKeys ? 'Only owners and admins can manage API keys' : undefined}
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
              disabled={!canManageKeys}
              title={!canManageKeys ? 'Only owners and admins can manage API keys' : undefined}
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
                  <th className="text-left font-normal py-2.5">Origins</th>
                  <th className="text-left font-normal py-2.5">Expires</th>
                  <th className="text-right font-normal py-2.5">Last used</th>
                  <th className="text-right font-normal px-5 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {apiKeys.map((apiKey) => {
                  const status = keyStatus(apiKey);
                  const type = typeChip(apiKey.type);
                  const expiry = expiryDisplay(apiKey.expiresAt);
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
                      <td className="py-3">
                        <OriginsCell
                          type={apiKey.type}
                          origins={apiKey.allowedOrigins}
                        />
                      </td>
                      <td className="py-3">
                        <span
                          className={expiry.chip}
                          title={expiry.tooltip}
                          style={expiry.style}
                        >
                          {expiry.label}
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
                          {apiKey.type === 'publishable' && (
                            <IconButton
                              onClick={() => setEditRestrictionsTarget(apiKey)}
                              label="Edit restrictions"
                            >
                              <ShieldCheck size={14} />
                            </IconButton>
                          )}
                          <IconButton
                            onClick={() => setRotateTarget(apiKey)}
                            label="Rotate"
                          >
                            <RefreshCw size={14} />
                          </IconButton>
                          <DangerIconButton
                            onClick={() => setRevokeTarget(apiKey)}
                            label="Revoke"
                          >
                            <Trash2 size={14} />
                          </DangerIconButton>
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
          createMutation.mutate({
            type: payload.type,
            label: payload.label,
            allowedOrigins: payload.allowedOrigins,
            expiry: payload.expiry,
          });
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

      <EditRestrictionsModal
        target={editRestrictionsTarget}
        onClose={() => {
          setEditRestrictionsTarget(null);
          editRestrictionsMutation.reset();
        }}
        onSubmit={(body) =>
          editRestrictionsTarget &&
          editRestrictionsMutation.mutate({
            id: editRestrictionsTarget.id,
            ...body,
          })
        }
        submitting={editRestrictionsMutation.isPending}
        error={editRestrictionsMutation.error}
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

function DangerIconButton({
  onClick,
  label,
  children,
}: {
  onClick: () => void;
  label: string;
  children: ReactNode;
}) {
  // Always-red icon button for destructive actions (revoke key, etc.).
  // var(--danger) resolves to a readable red in both themes
  // (#a23030 light, #e78686 dark) so the affordance is consistent.
  return (
    <button
      type="button"
      onClick={onClick}
      className="p-1.5 rounded hover:bg-bg-sunken transition-colors"
      title={label}
      aria-label={label}
      style={{ color: 'var(--danger)' }}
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

  const open = !!target;
  const trimmed = draft.trim();
  const currentLabel = target?.label ?? '';
  const noop = trimmed === currentLabel.trim();

  return (
    <ModalShell open={open} onClose={onClose} size="sm" labelledBy="rename-key-title">
      <ModalHeader
        kind={null}
        icon={<Pencil size={16} />}
        title="Rename key"
        subtitle={target ? `${target.keyPrefix}…` : undefined}
        titleId="rename-key-title"
      />
      <ModalBody>
        <div className="field">
          <label htmlFor="rename-label">Label</label>
          <input
            id="rename-label"
            className="input"
            placeholder="e.g. Production widget"
            value={draft}
            onChange={(e) => setDraft(e.target.value.slice(0, LABEL_MAX))}
            maxLength={LABEL_MAX}
            autoFocus
          />
          <div className="hint text-right mono tnum">
            {draft.length}/{LABEL_MAX}
          </div>
        </div>
        <InlineError error={error} fallback="Failed to rename key" />
      </ModalBody>
      <ModalFooter
        primaryLabel="Save"
        onPrimary={() => onSubmit(trimmed.length > 0 ? trimmed : null)}
        onCancel={onClose}
        primaryDisabled={noop || submitting}
        primaryLoading={submitting}
      />
    </ModalShell>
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
  const open = !!target;
  return (
    <ModalShell open={open} onClose={onClose} size="default" labelledBy="rotate-key-title">
      <ModalHeader
        kind="accent"
        icon={<RefreshCw size={16} />}
        title="Rotate API key"
        subtitle={
          target
            ? `${target.label ?? 'Untitled'} · ${target.keyPrefix}…`
            : 'Rotate this key'
        }
        titleId="rotate-key-title"
      />
      <ModalBody>
        {target && (
          <>
            <div className="mb-4">
              <Callout kind="warn" icon={<AlertTriangle size={14} />}>
                Rotation invalidates the current key immediately. Copy the new
                plaintext before closing the reveal that follows.
              </Callout>
            </div>
            <div className="rounded-lg border border-line divide-y divide-line">
              <ImpactRow
                icon={<AlertCircle size={16} style={{ color: 'var(--warning)' }} />}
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
            <div className="mt-4">
              <InlineError error={error} fallback="Failed to rotate key" />
            </div>
          </>
        )}
      </ModalBody>
      <ModalFooter
        primaryLabel="Rotate key"
        onPrimary={onConfirm}
        onCancel={onClose}
        primaryLoading={submitting}
        primaryDisabled={submitting}
      />
    </ModalShell>
  );
}

function OriginsCell({ type, origins }: { type: KeyType; origins: string[] }) {
  if (type === 'secret') {
    // Secret keys don't participate in origin checking — browser Origin header
    // isn't trusted for S2S traffic. Render an em-dash rather than "n/a" so
    // the column reads as cleanly not-applicable instead of misconfigured.
    return (
      <span
        className="text-[12.5px] text-fg-subtle mono"
        title="Origin restrictions don't apply to secret (server-to-server) keys"
      >
        —
      </span>
    );
  }
  if (origins.length === 0) {
    return (
      <span className="chip" title="Any origin can use this key">
        Any origin
      </span>
    );
  }
  if (origins.length === 1) {
    return (
      <span className="mono text-[11.5px] text-fg-muted" title={origins[0]}>
        {truncateOrigin(origins[0]!)}
      </span>
    );
  }
  return (
    <span
      className="chip"
      title={origins.join('\n')}
    >
      {origins.length} origins
    </span>
  );
}

function truncateOrigin(origin: string): string {
  if (origin.length <= 28) return origin;
  return origin.slice(0, 25) + '…';
}

interface ExpiryDisplay {
  label: string;
  chip: string;
  tooltip?: string;
  style?: React.CSSProperties;
}

function expiryDisplay(expiresAt: string | null): ExpiryDisplay {
  if (!expiresAt) {
    return { label: 'Never', chip: 'chip', tooltip: 'This key never expires' };
  }
  const target = new Date(expiresAt);
  const diffMs = target.getTime() - Date.now();
  const days = Math.floor(diffMs / 86_400_000);
  if (diffMs <= 0) {
    return {
      label: 'Expired',
      chip: 'chip chip-danger',
      tooltip: `Expired ${formatDate(expiresAt)}`,
    };
  }
  if (days <= 7) {
    return {
      label: `in ${Math.max(1, days)}d`,
      chip: 'chip chip-warn',
      tooltip: `Expires ${formatDate(expiresAt)}`,
    };
  }
  return {
    label: `in ${days}d`,
    chip: 'chip',
    tooltip: `Expires ${formatDate(expiresAt)}`,
  };
}

const EXPIRY_OPTIONS: Array<{ id: ExpiryPreset; label: string }> = [
  { id: 'never', label: 'Never' },
  { id: '30d', label: '30 days from now' },
  { id: '90d', label: '90 days from now' },
  { id: '1y', label: '1 year from now' },
];

interface EditRestrictionsModalProps {
  target: ApiKeyRecord | null;
  onClose: () => void;
  onSubmit: (body: { allowedOrigins?: string[]; expiry?: ExpiryPreset }) => void;
  submitting: boolean;
  error: Error | null;
}

function EditRestrictionsModal({
  target,
  onClose,
  onSubmit,
  submitting,
  error,
}: EditRestrictionsModalProps) {
  const [origins, setOrigins] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [expiry, setExpiry] = useState<ExpiryPreset>('never');
  const [invalidDraft, setInvalidDraft] = useState(false);

  useEffect(() => {
    if (!target) return;
    setOrigins(target.allowedOrigins);
    setDraft('');
    setInvalidDraft(false);
    setExpiry('never');
  }, [target]);

  const commitDraft = () => {
    const parts = draft
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    const invalid = parts.filter((p) => !isLikelyOrigin(p));
    if (invalid.length > 0) {
      setInvalidDraft(true);
      return;
    }
    setOrigins((existing) => {
      const merged = new Set([...existing, ...parts]);
      return Array.from(merged);
    });
    setDraft('');
    setInvalidDraft(false);
  };

  const removeOrigin = (origin: string) => {
    setOrigins((existing) => existing.filter((o) => o !== origin));
  };

  const open = !!target;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      size="default"
      labelledBy="edit-restrictions-title"
    >
      <ModalHeader
        kind={null}
        icon={<ShieldCheck size={16} />}
        title="Edit restrictions"
        subtitle={target ? `${target.keyPrefix}…` : undefined}
        titleId="edit-restrictions-title"
      />
      <ModalBody>
        {target && (
          <>
            <div className="field">
              <label htmlFor="origin-draft">Allowed origins</label>
              <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-[7px] bg-bg-elev" style={{ border: '1px solid var(--line)' }}>
                {origins.map((o) => (
                  <span
                    key={o}
                    className="inline-flex items-center gap-1 mono text-[11.5px] bg-bg-sunken rounded px-1.5 py-0.5"
                    style={{ border: '1px solid var(--line)' }}
                  >
                    <span className="text-fg-muted">{o}</span>
                    <button
                      type="button"
                      className="text-fg-subtle hover:text-[color:var(--danger)]"
                      onClick={() => removeOrigin(o)}
                      aria-label={`Remove ${o}`}
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
                <input
                  id="origin-draft"
                  className="flex-1 min-w-[180px] bg-transparent outline-none mono text-[12.5px] text-fg"
                  placeholder={
                    origins.length === 0
                      ? 'https://example.com — press Enter to add'
                      : 'Add another…'
                  }
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setInvalidDraft(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      commitDraft();
                    } else if (
                      e.key === 'Backspace' &&
                      draft === '' &&
                      origins.length > 0
                    ) {
                      setOrigins((existing) => existing.slice(0, -1));
                    }
                  }}
                  onBlur={() => draft.trim() && commitDraft()}
                  onPaste={(e) => {
                    const text = e.clipboardData.getData('text');
                    if (/[\n,]/.test(text)) {
                      e.preventDefault();
                      setDraft((d) => d + text);
                      setTimeout(commitDraft, 0);
                    }
                  }}
                />
              </div>
              <div className="hint mt-1">
                {origins.length === 0
                  ? 'Leave empty to allow any origin (current behavior for legacy keys).'
                  : `${origins.length} origin${origins.length === 1 ? '' : 's'} pinned.`}
              </div>
              {invalidDraft && (
                <div className="text-[11.5px] text-[color:var(--danger)] mt-1">
                  Must be an origin like{' '}
                  <code className="mono">https://example.com</code> or{' '}
                  <code className="mono">https://*.example.com</code> — no trailing
                  slash, no path.
                </div>
              )}
            </div>

            <div className="field">
              <label htmlFor="expiry-select">Expiry</label>
              <select
                id="expiry-select"
                className="input"
                value={expiry}
                onChange={(e) => setExpiry(e.target.value as ExpiryPreset)}
              >
                {EXPIRY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <div className="hint mt-1">
                Saving resets the expiry clock from now. Current expiry:{' '}
                {target.expiresAt ? formatDate(target.expiresAt) : 'Never'}.
              </div>
            </div>

            <InlineError error={error} fallback="Failed to update restrictions" />
          </>
        )}
      </ModalBody>
      <ModalFooter
        primaryLabel="Save"
        onPrimary={() => onSubmit({ allowedOrigins: origins, expiry })}
        onCancel={onClose}
        primaryLoading={submitting}
        primaryDisabled={submitting}
      />
    </ModalShell>
  );
}

function isLikelyOrigin(raw: string): boolean {
  // Mirror the server's isValidOriginPattern at a high level; server has the
  // authoritative validator (this is just UX feedback before submit).
  if (!/^https?:\/\//.test(raw)) return false;
  if (raw.endsWith('/')) return false;
  if (raw.includes(' ')) return false;
  const afterScheme = raw.slice(raw.indexOf('://') + 3);
  if (afterScheme.includes('/') || afterScheme.includes('?') || afterScheme.includes('#')) {
    return false;
  }
  if (afterScheme.startsWith('*.')) {
    return afterScheme.slice(2).includes('.');
  }
  // Non-wildcard host: require dot OR port (matches server rule).
  return afterScheme.includes('.') || /:\d+$/.test(afterScheme);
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

