import { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Callout,
  FeaturePreviewCallout,
  useConfirmSlug,
} from '../ui/index.js';

interface DeleteWorkspaceModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  workspaceSlug: string;
  conversationCount: number;
  leadCount: number;
  documentCount: number;
  loading?: boolean;
}

export function DeleteWorkspaceModal({
  open,
  onClose,
  onConfirm,
  workspaceSlug,
  conversationCount,
  leadCount,
  documentCount,
  loading = false,
}: DeleteWorkspaceModalProps) {
  const slug = useConfirmSlug(workspaceSlug);

  useEffect(() => {
    if (!open) slug.setValue('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <ModalShell open={open} onClose={onClose} size="sm" labelledBy="delete-workspace-title">
      <ModalHeader
        icon={<AlertTriangle size={16} />}
        kind="danger"
        title="Delete workspace?"
        subtitle="This cannot be undone."
        titleId="delete-workspace-title"
      />
      <ModalBody>
        <FeaturePreviewCallout>
          Tenant self-delete ships in v1.1. The confirmation flow below stays
          live so you can validate the guardrails (typed-slug, impact list),
          but the actual delete won't fire until the owner-only backend
          endpoint lands.
        </FeaturePreviewCallout>

        <div className="mb-4">
          <Callout kind="danger">Everything will be permanently deleted.</Callout>
        </div>

        <ul className="text-[12.5px] text-fg-muted list-disc pl-5 space-y-1 mb-4">
          <li>
            All conversations (<span className="mono tnum">{conversationCount}</span>)
          </li>
          <li>
            All leads (<span className="mono tnum">{leadCount}</span>)
          </li>
          <li>
            All knowledge documents (<span className="mono tnum">{documentCount}</span>)
          </li>
          <li>All integrations will be disconnected</li>
          <li>All team members will lose access</li>
        </ul>

        <div className="field">
          <label htmlFor="delete-workspace-slug">
            Type your workspace slug{' '}
            <span className="mono text-accent-ink">"{workspaceSlug}"</span> to confirm
          </label>
          <input
            id="delete-workspace-slug"
            className="input mono"
            value={slug.value}
            onChange={(e) => slug.setValue(e.target.value)}
            autoComplete="off"
            autoFocus
          />
        </div>
      </ModalBody>
      <ModalFooter
        primaryLabel="Delete forever"
        onPrimary={onConfirm}
        onCancel={onClose}
        destructive
        primaryDisabled
        primaryLoading={loading}
      />
    </ModalShell>
  );
}
