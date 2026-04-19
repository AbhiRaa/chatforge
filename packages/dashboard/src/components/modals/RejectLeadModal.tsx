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
  'Low intent / spam',
  'Invalid email',
  'Duplicate — already in pipeline',
  'Not our ICP',
  'Test / internal',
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
    // slug.setValue is stable (setState identity).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const subtitle = leadEmail ? `${leadName} · ${leadEmail}` : leadName;

  return (
    <ModalShell open={open} onClose={onClose} size="sm" labelledBy="reject-lead-title">
      <ModalHeader
        icon={<XCircle size={16} />}
        kind="danger"
        title="Reject lead"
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
          <label htmlFor="reject-note">
            Note <span className="text-[11.5px]" style={{ color: 'var(--fg-subtle)' }}>· optional</span>
          </label>
          <textarea
            id="reject-note"
            className="input"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add context for the team…"
          />
        </div>

        <label className="flex items-center gap-2 text-[12.5px] mb-4" style={{ color: 'var(--fg-muted)' }}>
          <input
            type="checkbox"
            checked={block}
            onChange={(e) => setBlock(e.target.checked)}
          />
          <span>Block this visitor / email from future capture</span>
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
