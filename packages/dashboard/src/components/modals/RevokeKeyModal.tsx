import { useEffect } from 'react';
import { KeySquare } from 'lucide-react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Callout,
  useConfirmSlug,
} from '../ui/index.js';

interface RevokeKeyModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  keyLabel: string;
  keyPrefix?: string;
  loading?: boolean;
}

export function RevokeKeyModal({
  open,
  onClose,
  onConfirm,
  keyLabel,
  keyPrefix,
  loading = false,
}: RevokeKeyModalProps) {
  const slug = useConfirmSlug('revoke');

  useEffect(() => {
    if (!open) slug.setValue('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const subtitle = keyPrefix
    ? `Immediately invalidate ${keyLabel} (${keyPrefix}…) everywhere it's used.`
    : `Immediately invalidate ${keyLabel} everywhere it's used.`;

  return (
    <ModalShell open={open} onClose={onClose} size="default" labelledBy="revoke-key-title">
      <ModalHeader
        icon={<KeySquare size={16} />}
        kind="danger"
        title="Revoke this key?"
        subtitle={subtitle}
        titleId="revoke-key-title"
      />
      <ModalBody>
        <div className="mb-4">
          <Callout kind="danger">
            Any service using this key will stop working immediately.
          </Callout>
        </div>

        <div className="field">
          <label htmlFor="revoke-slug">
            Type <span className="mono text-accent-ink">revoke</span> to confirm
          </label>
          <input
            id="revoke-slug"
            className="input mono"
            value={slug.value}
            onChange={(e) => slug.setValue(e.target.value)}
            autoComplete="off"
            autoFocus
          />
        </div>
      </ModalBody>
      <ModalFooter
        primaryLabel="Revoke key"
        onPrimary={onConfirm}
        onCancel={onClose}
        destructive
        primaryDisabled={!slug.confirmed}
        primaryLoading={loading}
      />
    </ModalShell>
  );
}
