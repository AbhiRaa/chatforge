import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  RadioCard,
  Callout,
  FeaturePreviewCallout,
} from '../ui/index.js';

export type ExportFormat = 'csv' | 'json' | 'jsonl';
export type ExportRange = '7d' | '30d' | '90d' | 'all' | 'custom';

export interface ExportConversationsPayload {
  format: ExportFormat;
  range: ExportRange;
  customFrom?: string;
  customTo?: string;
  include: {
    messages: boolean;
    visitor: boolean;
    leadScores: boolean;
    feedback: boolean;
  };
}

interface ExportConversationsModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: ExportConversationsPayload) => void;
  loading?: boolean;
  estimatedCount?: number;
  /**
   * When true, renders the honest-disabled preview state (Callout + disabled
   * primary). Use when the calling page has no real export endpoint yet.
   * Pages that actually hand back a CSV (e.g. client-side analytics dump)
   * should leave this false/omitted.
   */
  featurePreview?: boolean;
  /**
   * Number of explicitly selected rows. When > 0, the export targets those
   * rows specifically — date range is meaningless (selection wins server-side)
   * so the Range selector is disabled with a helper note.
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

export function ExportConversationsModal({
  open,
  onClose,
  onSubmit,
  loading = false,
  estimatedCount = 0,
  featurePreview = false,
  selectionCount = 0,
}: ExportConversationsModalProps) {
  const selectionMode = selectionCount > 0;
  const [format, setFormat] = useState<ExportFormat>('csv');
  const [range, setRange] = useState<ExportRange>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [include, setInclude] = useState({
    messages: true,
    visitor: true,
    leadScores: true,
    feedback: false,
  });

  useEffect(() => {
    if (!open) {
      setFormat('csv');
      setRange('30d');
      setCustomFrom('');
      setCustomTo('');
      setInclude({
        messages: true,
        visitor: true,
        leadScores: true,
        feedback: false,
      });
    }
  }, [open]);

  const isLarge = estimatedCount > 1000;

  const toggleInclude = (key: keyof typeof include) =>
    setInclude((prev) => ({ ...prev, [key]: !prev[key] }));

  const submit = () => {
    // In selection mode the server uses `ids` and ignores range + dates, so
    // normalize the payload to the safest defaults regardless of what the
    // disabled UI is showing.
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
    <ModalShell open={open} onClose={onClose} size="default" labelledBy="export-title">
      <ModalHeader
        icon={<Download size={16} />}
        kind={null}
        title="Export conversations"
        subtitle="Download conversation data for offline analysis."
        titleId="export-title"
      />
      <ModalBody>
        {featurePreview && (
          <FeaturePreviewCallout>
            Server-side conversation export ships in v1.1. You can still set
            your preferred format and range — your selections help us decide
            which pipeline to build first.
          </FeaturePreviewCallout>
        )}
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
          <label htmlFor="export-range">Date range</label>
          <select
            id="export-range"
            className="input"
            value={selectionMode ? 'all' : range}
            onChange={(e) => setRange(e.target.value as ExportRange)}
            disabled={selectionMode}
            aria-describedby={selectionMode ? 'export-range-note' : undefined}
          >
            {RANGE_OPTIONS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
          {selectionMode && (
            <p
              id="export-range-note"
              className="mt-1.5 text-[11.5px] text-fg-subtle"
            >
              Exporting {selectionCount} selected row
              {selectionCount === 1 ? '' : 's'}. Date range doesn't apply when
              specific rows are chosen.
            </p>
          )}
        </div>

        {range === 'custom' && !selectionMode && (
          <div className="field-row">
            <div>
              <label htmlFor="export-from">From</label>
              <input
                id="export-from"
                type="date"
                className="input mono"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="export-to">To</label>
              <input
                id="export-to"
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
              checked={include.messages}
              onChange={() => toggleInclude('messages')}
              label="Message content"
            />
            <IncludeRow
              checked={include.visitor}
              onChange={() => toggleInclude('visitor')}
              label="Visitor metadata"
            />
            <IncludeRow
              checked={include.leadScores}
              onChange={() => toggleInclude('leadScores')}
              label="Lead scores"
            />
            <IncludeRow
              checked={include.feedback}
              onChange={() => toggleInclude('feedback')}
              label="Feedback (thumbs up/down)"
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
        primaryDisabled={featurePreview}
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
