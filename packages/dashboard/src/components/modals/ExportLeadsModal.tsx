import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  RadioCard,
  Callout,
} from '../ui/index.js';

export type ExportFormat = 'csv' | 'json' | 'jsonl';
export type ExportRange = '7d' | '30d' | '90d' | 'all' | 'custom';

export interface ExportLeadsPayload {
  format: ExportFormat;
  range: ExportRange;
  customFrom?: string;
  customTo?: string;
  include: {
    contact: boolean;
    interests: boolean;
    signals: boolean;
    scoreBreakdown: boolean;
  };
}

interface ExportLeadsModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: ExportLeadsPayload) => void;
  loading?: boolean;
  estimatedCount?: number;
  /**
   * Number of explicitly selected rows. When > 0, the export targets those
   * rows specifically — date range is meaningless (selection wins server-side)
   * so the Range selector is disabled with a helper note. Mirrors the
   * ExportConversationsModal behavior.
   */
  selectionCount?: number;
}

const RANGE_OPTIONS: ReadonlyArray<{ id: ExportRange; label: string }> = [
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'all', label: 'All time' },
  { id: 'custom', label: 'Custom' },
];

export function ExportLeadsModal({
  open,
  onClose,
  onSubmit,
  loading = false,
  estimatedCount = 0,
  selectionCount = 0,
}: ExportLeadsModalProps) {
  const selectionMode = selectionCount > 0;

  const [format, setFormat] = useState<ExportFormat>('csv');
  const [range, setRange] = useState<ExportRange>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [include, setInclude] = useState({
    contact: true,
    interests: true,
    signals: true,
    scoreBreakdown: false,
  });

  useEffect(() => {
    if (!open) {
      setFormat('csv');
      setRange('30d');
      setCustomFrom('');
      setCustomTo('');
      setInclude({
        contact: true,
        interests: true,
        signals: true,
        scoreBreakdown: false,
      });
    }
  }, [open]);

  const isLarge = estimatedCount > 1000;

  const toggleInclude = (key: keyof typeof include) =>
    setInclude((prev) => ({ ...prev, [key]: !prev[key] }));

  const submit = () => {
    const effectiveRange: ExportRange = selectionMode ? 'all' : range;
    onSubmit({
      format,
      range: effectiveRange,
      customFrom: !selectionMode && effectiveRange === 'custom' ? customFrom : undefined,
      customTo: !selectionMode && effectiveRange === 'custom' ? customTo : undefined,
      include,
    });
  };

  return (
    <ModalShell open={open} onClose={onClose} size="default" labelledBy="export-leads-title">
      <ModalHeader
        icon={<Download size={16} />}
        kind={null}
        title="Export leads"
        subtitle="Download captured leads with contact, interests, signals, and score breakdown."
        titleId="export-leads-title"
      />
      <ModalBody>
        <div className="field">
          <label>Format</label>
          <div className="grid grid-cols-3 gap-2">
            <RadioCard
              selected={format === 'csv'}
              onClick={() => setFormat('csv')}
              title="CSV"
              subtitle="Spreadsheet-friendly"
            />
            <RadioCard
              selected={format === 'json'}
              onClick={() => setFormat('json')}
              title="JSON"
              subtitle="Nested, full detail"
            />
            <RadioCard
              selected={format === 'jsonl'}
              onClick={() => setFormat('jsonl')}
              title="JSONL"
              subtitle="Stream-friendly, one per line"
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="export-leads-range">Date range</label>
          <select
            id="export-leads-range"
            className="input"
            value={selectionMode ? 'all' : range}
            onChange={(e) => setRange(e.target.value as ExportRange)}
            disabled={selectionMode}
            aria-describedby={selectionMode ? 'export-leads-range-note' : undefined}
          >
            {RANGE_OPTIONS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
          {selectionMode && (
            <p
              id="export-leads-range-note"
              className="mt-1.5 text-[11.5px] text-fg-subtle"
            >
              Exporting {selectionCount} selected lead
              {selectionCount === 1 ? '' : 's'}. Date range doesn't apply when
              specific rows are chosen.
            </p>
          )}
        </div>

        {range === 'custom' && !selectionMode && (
          <div className="field-row">
            <div>
              <label htmlFor="export-leads-from">From</label>
              <input
                id="export-leads-from"
                type="date"
                className="input mono"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="export-leads-to">To</label>
              <input
                id="export-leads-to"
                type="date"
                className="input mono"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
              />
            </div>
          </div>
        )}

        <div className="field">
          <label>Include</label>
          <div
            className="rounded-lg divide-y"
            style={{
              border: '1px solid var(--line)',
              background: 'var(--bg-elev)',
            }}
          >
            <IncludeRow
              checked={include.contact}
              onChange={() => toggleInclude('contact')}
              label="Contact info (name, email, phone, organization)"
            />
            <IncludeRow
              checked={include.interests}
              onChange={() => toggleInclude('interests')}
              label="Product interests"
            />
            <IncludeRow
              checked={include.signals}
              onChange={() => toggleInclude('signals')}
              label="Signal tags (bulk inquiry, exit intent, etc.)"
            />
            <IncludeRow
              checked={include.scoreBreakdown}
              onChange={() => toggleInclude('scoreBreakdown')}
              label="Score breakdown (per-signal contributions)"
            />
          </div>
        </div>

        {isLarge && (
          <Callout kind="accent">
            Large exports may take a few seconds to prepare. The download will
            start automatically when it's ready.
          </Callout>
        )}
      </ModalBody>
      <ModalFooter
        primaryLabel="Start export"
        onPrimary={submit}
        onCancel={onClose}
        primaryLoading={loading}
      />
    </ModalShell>
  );
}

function IncludeRow({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <label
      className="flex items-center gap-3 px-3 py-2.5 cursor-pointer text-[13px] text-fg"
      style={{ borderColor: 'var(--line)' }}
    >
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span>{label}</span>
    </label>
  );
}
