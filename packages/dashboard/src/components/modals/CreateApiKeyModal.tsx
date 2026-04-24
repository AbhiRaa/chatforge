import { useEffect, useState } from 'react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  RadioCard,
} from '../ui/index.js';

export type ApiKeyType = 'publishable' | 'secret';
export type ApiKeyExpiry = 'never' | '30d' | '90d' | '1y';

export interface CreateApiKeyPayload {
  type: ApiKeyType;
  label: string;
  allowedOrigins: string[];
  expiry: ApiKeyExpiry;
}

interface CreateApiKeyModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: CreateApiKeyPayload) => void;
  loading?: boolean;
  error?: string | null;
}

const LABEL_MAX = 64;

const EXPIRY_OPTIONS: Array<{ id: ApiKeyExpiry; label: string }> = [
  { id: 'never', label: 'Never' },
  { id: '30d', label: '30 days' },
  { id: '90d', label: '90 days' },
  { id: '1y', label: '1 year' },
];

export function CreateApiKeyModal({
  open,
  onClose,
  onSubmit,
  loading = false,
  error = null,
}: CreateApiKeyModalProps) {
  const [type, setType] = useState<ApiKeyType>('publishable');
  const [label, setLabel] = useState('');
  const [origins, setOrigins] = useState('');
  const [expiry, setExpiry] = useState<ApiKeyExpiry>('never');

  useEffect(() => {
    if (!open) {
      setType('publishable');
      setLabel('');
      setOrigins('');
      setExpiry('never');
    }
  }, [open]);

  const canSubmit = label.trim().length > 0 && !loading;

  const submit = () => {
    if (!canSubmit) return;
    onSubmit({
      type,
      label: label.trim(),
      allowedOrigins:
        type === 'publishable'
          ? origins
              .split(/[\n,]/)
              .map((s) => s.trim())
              .filter(Boolean)
          : [],
      expiry,
    });
  };

  return (
    <ModalShell open={open} onClose={onClose} size="default" labelledBy="create-key-title">
      <ModalHeader
        kind={null}
        title="Create API key"
        subtitle="Generate a new key for this workspace."
        titleId="create-key-title"
      />
      <ModalBody>
        <div className="field">
          <label>Key type</label>
          <div className="grid grid-cols-2 gap-2 mt-1">
            <RadioCard
              selected={type === 'publishable'}
              onClick={() => setType('publishable')}
              title="Publishable"
              subtitle="For client-side use in your widget embed. Safe to expose."
              chip={
                <code className="text-[10px] mono bg-bg-sunken border border-line px-1 py-0.5 rounded text-fg-muted">
                  pk_
                </code>
              }
            />
            <RadioCard
              selected={type === 'secret'}
              onClick={() => setType('secret')}
              title="Secret"
              subtitle="Server-to-server only. Never expose in browser code."
              chip={
                <code className="text-[10px] mono bg-bg-sunken border border-line px-1 py-0.5 rounded text-fg-muted">
                  sk_
                </code>
              }
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="key-label">Label</label>
          <input
            id="key-label"
            className="input"
            placeholder="e.g. Production widget"
            value={label}
            onChange={(e) => setLabel(e.target.value.slice(0, LABEL_MAX))}
            maxLength={LABEL_MAX}
            autoFocus
          />
          <div className="hint text-right mono tnum">
            {label.length}/{LABEL_MAX}
          </div>
        </div>

        {type === 'publishable' && (
          <div className="field">
            <label htmlFor="key-origins">Allowed origins</label>
            <textarea
              id="key-origins"
              className="input mono"
              rows={3}
              placeholder={'https://example.com\nhttps://app.example.com'}
              value={origins}
              onChange={(e) => setOrigins(e.target.value)}
            />
            <div className="hint">One domain per line. Leave blank to allow any origin.</div>
          </div>
        )}

        <div className="field">
          <label htmlFor="key-expiry">Expiry</label>
          <select
            id="key-expiry"
            className="input"
            value={expiry}
            onChange={(e) => setExpiry(e.target.value as ApiKeyExpiry)}
          >
            {EXPIRY_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-md px-3 py-2 text-[12.5px]"
            style={{ background: 'var(--danger-weak)', color: 'var(--danger)' }}
          >
            {error}
          </div>
        )}
      </ModalBody>
      <ModalFooter
        primaryLabel="Create key"
        onPrimary={submit}
        onCancel={onClose}
        primaryDisabled={!canSubmit}
        primaryLoading={loading}
      />
    </ModalShell>
  );
}
