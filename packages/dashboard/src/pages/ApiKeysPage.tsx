import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  RefreshCw,
  Trash2,
  Copy,
  Check,
  Eye,
  EyeOff,
  Pencil,
  AlertTriangle,
  AlertCircle,
  PauseCircle,
  KeyRound,
  X,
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
  title: string;
  label: string | null;
  type: KeyType;
  keyPrefix: string;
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

  const [createType, setCreateType] = useState<KeyType>('publishable');
  const [createLabel, setCreateLabel] = useState('');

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
        setCreateType('publishable');
        setCreateLabel('');
        setReveal({
          plaintext: data.key,
          title: 'Key Created',
          label: data.label,
          type: data.type,
          keyPrefix: data.keyPrefix,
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
        title: 'Key Rotated',
        label: data.label,
        type: data.type,
        keyPrefix: data.keyPrefix,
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

  const handleCreateSubmit = () => {
    createMutation.mutate({
      type: createType,
      ...(createLabel.trim() ? { label: createLabel.trim() } : {}),
    });
  };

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

      <CreateKeyModal
        open={showCreateModal}
        onClose={() => {
          setShowCreateModal(false);
          setCreateType('publishable');
          setCreateLabel('');
          createMutation.reset();
        }}
        type={createType}
        setType={setCreateType}
        label={createLabel}
        setLabel={setCreateLabel}
        onSubmit={handleCreateSubmit}
        submitting={createMutation.isPending}
        error={createMutation.error as Error | null}
      />

      <RevealKeyModal
        context={reveal}
        onClose={() => setReveal(null)}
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
        error={renameMutation.error as Error | null}
      />

      <RotateKeyModal
        target={rotateTarget}
        onClose={() => {
          setRotateTarget(null);
          rotateMutation.reset();
        }}
        onConfirm={() => rotateTarget && rotateMutation.mutate(rotateTarget.id)}
        submitting={rotateMutation.isPending}
        error={rotateMutation.error as Error | null}
      />

      <RevokeKeyModal
        target={revokeTarget}
        onClose={() => {
          setRevokeTarget(null);
          revokeMutation.reset();
        }}
        onConfirm={() => revokeTarget && revokeMutation.mutate(revokeTarget.id)}
        submitting={revokeMutation.isPending}
        error={revokeMutation.error as Error | null}
      />
    </div>
  );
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

interface CreateKeyModalProps {
  open: boolean;
  onClose: () => void;
  type: KeyType;
  setType: (t: KeyType) => void;
  label: string;
  setLabel: (v: string) => void;
  onSubmit: () => void;
  submitting: boolean;
  error: Error | null;
}

function CreateKeyModal({
  open,
  onClose,
  type,
  setType,
  label,
  setLabel,
  onSubmit,
  submitting,
  error,
}: CreateKeyModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create API Key"
      footer={
        <div className="flex items-center justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={onSubmit} loading={submitting}>
            Create
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">Key Type</label>
          <div className="grid grid-cols-2 gap-2">
            <TypeCard
              selected={type === 'publishable'}
              onClick={() => setType('publishable')}
              title="Publishable"
              prefix="pk_"
              tagline="Widget embed, client-side use."
            />
            <TypeCard
              selected={type === 'secret'}
              onClick={() => setType('secret')}
              title="Secret"
              prefix="sk_"
              tagline="Server-side API calls."
            />
          </div>
        </div>

        <div>
          <Input
            label="Label (optional)"
            placeholder="e.g. Production Widget"
            value={label}
            onChange={(e) => setLabel(e.target.value.slice(0, LABEL_MAX))}
            maxLength={LABEL_MAX}
          />
          <div className="text-xs text-gray-400 mt-1 text-right">
            {label.length}/{LABEL_MAX}
          </div>
        </div>

        <InlineError error={error} fallback="Failed to create key" />
      </div>
    </Modal>
  );
}

function TypeCard({
  selected,
  onClick,
  title,
  prefix,
  tagline,
}: {
  selected: boolean;
  onClick: () => void;
  title: string;
  prefix: string;
  tagline: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left rounded-lg border p-3 transition-colors ${
        selected
          ? 'border-accent bg-accent-weak'
          : 'border-line bg-bg-elev hover:border-line-strong'
      }`}
    >
      <div className="flex items-center gap-2">
        <span className="text-[13.5px] font-medium text-fg">{title}</span>
        <code className="text-[10px] bg-bg-sunken border border-line px-1 py-0.5 rounded text-fg-muted">
          {prefix}
        </code>
      </div>
      <p className="text-xs text-fg-muted mt-1">{tagline}</p>
    </button>
  );
}

interface RevealKeyModalProps {
  context: RevealContext | null;
  onClose: () => void;
}

function RevealKeyModal({ context, onClose }: RevealKeyModalProps) {
  const [hidden, setHidden] = useState(true);
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    if (context) {
      setHidden(true);
      setCopied(false);
    }
  }, [context]);

  const handleCopy = async () => {
    if (!context) return;
    await navigator.clipboard.writeText(context.plaintext);
    setCopied(true);
    toast.success('Key copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  const maskedValue = context
    ? `${context.keyPrefix}${'•'.repeat(Math.max(context.plaintext.length - context.keyPrefix.length, 0))}`
    : '';

  return (
    <Modal
      open={!!context}
      onClose={onClose}
      title={context?.title ?? 'API Key'}
      footer={
        <div className="flex items-center justify-between gap-3">
          {!copied ? (
            <span className="text-xs text-amber-700 inline-flex items-center gap-1.5">
              <AlertTriangle size={12} />
              You haven't copied this key yet
            </span>
          ) : (
            <span className="text-xs text-green-700 inline-flex items-center gap-1.5">
              <Check size={12} />
              Copied — save it to your secret manager
            </span>
          )}
          <Button onClick={onClose}>I've saved this key</Button>
        </div>
      }
    >
      {context && (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
            <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
            <div className="text-sm text-amber-900">
              <strong>This is the only time you'll see this key.</strong> Copy it now — we only
              store a hash.
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {context.label && (
              <span className="inline-flex items-center gap-1 rounded-full bg-bg-sunken px-2 py-0.5 text-fg-muted">
                <span className="text-fg-subtle">Label</span>
                <span className="font-medium text-fg">{context.label}</span>
              </span>
            )}
            <span className={typeChip(context.type).cls}>{typeChip(context.type).label}</span>
            <code className="text-xs bg-bg-sunken px-1.5 py-0.5 rounded text-fg-muted mono">
              {context.keyPrefix}…
            </code>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex-1 px-3 py-2 bg-bg-sunken border border-line rounded-lg text-sm font-mono text-fg break-all">
              {hidden ? maskedValue : context.plaintext}
            </div>
            <button
              type="button"
              onClick={() => setHidden((v) => !v)}
              className="p-2 text-fg-muted hover:text-fg border border-line rounded-lg"
              title={hidden ? 'Show' : 'Hide'}
            >
              {hidden ? <Eye size={16} /> : <EyeOff size={16} />}
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="p-2 text-fg-muted hover:text-fg border border-line rounded-lg"
              title="Copy"
            >
              {copied ? (
                <Check size={16} className="text-[color:var(--success)]" />
              ) : (
                <Copy size={16} />
              )}
            </button>
          </div>
        </div>
      )}
    </Modal>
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
            <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
              <AlertTriangle size={20} className="text-amber-600" />
            </div>
            <div className="min-w-0">
              <p className="text-sm text-gray-700">
                Rotate <strong>{target.label || 'Untitled'}</strong>{' '}
                <code className="text-xs bg-bg-sunken px-1 py-0.5 rounded text-fg-muted mono">
                  {target.keyPrefix}…
                </code>
                ?
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-gray-200 divide-y divide-gray-100">
            <ImpactRow
              icon={<PauseCircle size={16} className="text-amber-600" />}
              iconBg="bg-amber-50"
              title="The current key stops working immediately"
              detail="All existing requests using this key will start failing."
            />
            <ImpactRow
              icon={<KeyRound size={16} className="text-indigo-600" />}
              iconBg="bg-indigo-50"
              title="A new key is generated with the same type and label"
              detail="You'll see the new plaintext once — copy it before closing."
            />
            <ImpactRow
              icon={<AlertCircle size={16} className="text-red-600" />}
              iconBg="bg-red-50"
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

interface RevokeKeyModalProps {
  target: ApiKeyRecord | null;
  onClose: () => void;
  onConfirm: () => void;
  submitting: boolean;
  error: Error | null;
}

function RevokeKeyModal({ target, onClose, onConfirm, submitting, error }: RevokeKeyModalProps) {
  return (
    <Modal
      open={!!target}
      onClose={onClose}
      title="Revoke API Key"
      footer={
        <div className="flex items-center justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="danger" onClick={onConfirm} loading={submitting}>
            Revoke
          </Button>
        </div>
      }
    >
      {target && (
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center shrink-0">
              <AlertTriangle size={20} className="text-red-600" />
            </div>
            <div className="min-w-0">
              <p className="text-sm text-gray-700">
                Revoke <strong>{target.label || 'Untitled'}</strong>{' '}
                <code className="text-xs bg-bg-sunken px-1 py-0.5 rounded text-fg-muted mono">
                  {target.keyPrefix}…
                </code>
                ?
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-gray-200 divide-y divide-gray-100">
            <ImpactRow
              icon={<AlertCircle size={16} className="text-red-600" />}
              iconBg="bg-red-50"
              title="This key stops working immediately"
              detail="Any request made with this key will fail with 401."
            />
            <ImpactRow
              icon={<X size={16} className="text-red-600" />}
              iconBg="bg-red-50"
              title="Revocation cannot be undone"
              detail="If you need this key back, you'll have to create a new one."
            />
            <ImpactRow
              icon={<AlertTriangle size={16} className="text-amber-600" />}
              iconBg="bg-amber-50"
              title="Any widget embed or server call using this key will fail"
              detail="Rotate instead if you just want a fresh secret with the same label."
            />
          </div>

          <InlineError error={error} fallback="Failed to revoke key" />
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
    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm">
      <AlertCircle size={16} className="text-red-600 shrink-0 mt-0.5" />
      <div className="text-red-800">{msg}</div>
    </div>
  );
}
