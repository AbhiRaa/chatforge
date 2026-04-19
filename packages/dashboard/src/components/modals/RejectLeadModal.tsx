import { useEffect, useState } from 'react';
import { XCircle } from 'lucide-react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  useConfirmSlug,
} from '../ui/index.js';

interface RejectLeadModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (payload: { reason: string; note: string; block: boolean }) => void;
  leadName: string;
  leadEmail?: string | null;
  loading?: boolean;
}

const REASONS = [
  'Not a real person',
  'Test submission',
  'Duplicate of existing lead',
  'Spam/junk',
  'Wrong contact info',
  'Other',
];

export function RejectLeadModal({
  open,
  onClose,
  onConfirm,
  leadName,
  leadEmail,
  loading = false,
}: RejectLeadModalProps) {
  const [reason, setReason] = useState(REASONS[0]!);
  const [note, setNote] = useState('');
  const [block, setBlock] = useState(false);
  const slug = useConfirmSlug('reject');

  useEffect(() => {
    if (!open) {
      setReason(REASONS[0]!);
      setNote('');
      setBlock(false);
      slug.setValue('');
    }
    // slug.setValue is stable (setState)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const subtitle = leadEmail ? `${leadName} · ${leadEmail}` : leadName;

  return (
    <ModalShell open={open} onClose={onClose} size="sm" labelledBy="reject-lead-title">
      <ModalHeader
        icon={<XCircle size={16} />}
        kind="danger"
        title="Reject this lead"
        subtitle={subtitle}
        titleId="reject-lead-title"
      />
      <ModalBody>
        <div className="field">
          <label htmlFor="reject-reason">Reason</label>
          <select
            id="reject-reason"
            className="input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          >
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="reject-note">Note (optional)</label>
          <textarea
            id="reject-note"
            className="input"
            style={{ height: 72, padding: '8px 10px', resize: 'vertical' }}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add any context for audit logs"
          />
        </div>

        <label className="flex items-start gap-2 text-[12.5px] text-fg-muted mb-4">
          <input
            type="checkbox"
            checked={block}
            onChange={(e) => setBlock(e.target.checked)}
            className="mt-0.5"
          />
          <span>Block this visitor/email from future captures</span>
        </label>

        <div className="field">
          <label htmlFor="reject-slug">
            Type <span className="mono text-accent-ink">reject</span> to confirm
          </label>
          <input
            id="reject-slug"
            className="input mono"
            value={slug.value}
            onChange={(e) => slug.setValue(e.target.value)}
            autoComplete="off"
          />
        </div>
      </ModalBody>
      <ModalFooter
        primaryLabel="Reject lead"
        onPrimary={() => onConfirm({ reason, note, block })}
        onCancel={onClose}
        destructive
        primaryDisabled={!slug.confirmed}
        primaryLoading={loading}
      />
    </ModalShell>
  );
}
