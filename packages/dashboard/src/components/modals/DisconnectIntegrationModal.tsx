import { useEffect } from 'react';
import { Unlink } from 'lucide-react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  useConfirmSlug,
} from '../ui/index.js';

interface DisconnectIntegrationModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  integration: string;
  loading?: boolean;
  impact?: string[];
}

const DEFAULT_IMPACT = [
  'Products catalog will stop updating',
  'Existing synced data is retained',
  'Can reconnect anytime with the same credentials',
];

export function DisconnectIntegrationModal({
  open,
  onClose,
  onConfirm,
  integration,
  loading = false,
  impact = DEFAULT_IMPACT,
}: DisconnectIntegrationModalProps) {
  const slug = useConfirmSlug('disconnect');

  useEffect(() => {
    if (!open) slug.setValue('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <ModalShell open={open} onClose={onClose} size="sm" labelledBy="disconnect-title">
      <ModalHeader
        icon={<Unlink size={16} />}
        kind="danger"
        title={`Disconnect ${integration}?`}
        subtitle="Scheduled syncs will stop."
        titleId="disconnect-title"
      />
      <ModalBody>
        <ul className="text-[12.5px] text-fg-muted list-disc pl-5 space-y-1 mb-4">
          {impact.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>

        <div className="field">
          <label htmlFor="disconnect-slug">
            Type <span className="mono text-accent-ink">disconnect</span> to confirm
          </label>
          <input
            id="disconnect-slug"
            className="input mono"
            value={slug.value}
            onChange={(e) => slug.setValue(e.target.value)}
            autoComplete="off"
            autoFocus
          />
        </div>
      </ModalBody>
      <ModalFooter
        primaryLabel="Disconnect"
        onPrimary={onConfirm}
        onCancel={onClose}
        destructive
        primaryDisabled={!slug.confirmed}
        primaryLoading={loading}
      />
    </ModalShell>
  );
}
