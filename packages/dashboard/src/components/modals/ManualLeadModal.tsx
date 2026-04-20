import { useEffect, useState } from 'react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
} from '../ui/index.js';

export type ManualLeadType = 'warm' | 'contact' | 'customer' | 'b2b';
export type ManualLeadPriority = 'low' | 'normal' | 'high' | 'urgent';

export interface ManualLeadPayload {
  name: string;
  email: string;
  organization: string;
  phone: string;
  type: ManualLeadType;
  priority: ManualLeadPriority;
  interest: string;
  source: string;
  notes: string;
  fireWebhook: boolean;
}

interface ManualLeadModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: ManualLeadPayload) => void;
  loading?: boolean;
  error?: string | null;
}

const TYPES: ManualLeadType[] = ['warm', 'contact', 'customer', 'b2b'];
const PRIORITIES: ManualLeadPriority[] = ['low', 'normal', 'high', 'urgent'];

const EMPTY: ManualLeadPayload = {
  name: '',
  email: '',
  organization: '',
  phone: '',
  type: 'warm',
  priority: 'normal',
  interest: '',
  source: 'manual',
  notes: '',
  fireWebhook: false,
};

// Matches z.string().email() shape closely enough to catch typos client-side.
// The backend still re-validates with Zod — this is a UX guard to avoid a 400
// round-trip on obviously malformed addresses.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ManualLeadModal({
  open,
  onClose,
  onSubmit,
  loading = false,
  error = null,
}: ManualLeadModalProps) {
  const [form, setForm] = useState<ManualLeadPayload>(EMPTY);

  useEffect(() => {
    if (!open) setForm(EMPTY);
  }, [open]);

  const trimmedEmail = form.email.trim();
  const emailInvalid = trimmedEmail.length > 0 && !EMAIL_RE.test(trimmedEmail);
  const canSubmit =
    !loading &&
    !emailInvalid &&
    (form.name.trim().length > 0 || trimmedEmail.length > 0);

  return (
    <ModalShell open={open} onClose={onClose} size="lg" labelledBy="manual-lead-title">
      <ModalHeader
        kind={null}
        title="Add lead manually"
        subtitle="Create a lead record outside the normal capture flow."
        titleId="manual-lead-title"
      />
      <ModalBody>
        <div className="field-row">
          <div>
            <label htmlFor="lead-name">Name</label>
            <input
              id="lead-name"
              className="input"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              autoFocus
            />
          </div>
          <div>
            <label htmlFor="lead-email">Email</label>
            <input
              id="lead-email"
              type="email"
              className="input"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="name@company.com"
            />
            {emailInvalid && (
              <div className="hint" style={{ color: 'var(--danger)' }}>
                Enter a valid email like name@company.com
              </div>
            )}
          </div>
        </div>

        <div className="field-row">
          <div>
            <label htmlFor="lead-org">Organization</label>
            <input
              id="lead-org"
              className="input"
              value={form.organization}
              onChange={(e) => setForm({ ...form, organization: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="lead-phone">Phone</label>
            <input
              id="lead-phone"
              type="tel"
              className="input"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="+91 98…"
            />
          </div>
        </div>

        <div className="field-row">
          <div>
            <label htmlFor="lead-type">Type</label>
            <select
              id="lead-type"
              className="input"
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value as ManualLeadType })}
            >
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="lead-priority">Priority</label>
            <select
              id="lead-priority"
              className="input"
              value={form.priority}
              onChange={(e) =>
                setForm({ ...form, priority: e.target.value as ManualLeadPriority })
              }
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field-row">
          <div>
            <label htmlFor="lead-interest">Interest</label>
            <input
              id="lead-interest"
              className="input"
              value={form.interest}
              onChange={(e) => setForm({ ...form, interest: e.target.value })}
              placeholder="Pricing, demo, product line…"
            />
          </div>
          <div>
            <label htmlFor="lead-source">Source</label>
            <input
              id="lead-source"
              className="input"
              value={form.source}
              onChange={(e) => setForm({ ...form, source: e.target.value })}
              placeholder="manual, event, referral…"
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="lead-notes">Notes</label>
          <textarea
            id="lead-notes"
            className="input"
            rows={3}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Context for the team…"
          />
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
        primaryLabel="Create lead"
        onPrimary={() => onSubmit(form)}
        onCancel={onClose}
        primaryDisabled={!canSubmit}
        primaryLoading={loading}
        extra={
          <label
            className="flex items-center gap-2 text-[12.5px]"
            style={{ color: 'var(--fg-muted)' }}
          >
            <input
              type="checkbox"
              checked={form.fireWebhook}
              onChange={(e) => setForm({ ...form, fireWebhook: e.target.checked })}
            />
            <span>Fire webhook immediately</span>
          </label>
        }
      />
    </ModalShell>
  );
}
