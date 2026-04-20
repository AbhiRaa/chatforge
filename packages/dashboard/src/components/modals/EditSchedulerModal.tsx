import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import {
  ModalShell,
  ModalHeader,
  ModalBody,
  ModalFooter,
  FeaturePreviewCallout,
} from '../ui/index.js';

export type SchedulerCadence =
  | 'every_5m'
  | 'every_hour'
  | 'every_6h'
  | 'daily'
  | 'weekly'
  | 'custom';
export type SchedulerBackoff = 'linear' | 'exponential';

export interface SchedulerFormPayload {
  cadence: SchedulerCadence;
  customCron: string;
  queue: string;
  maxRetries: number;
  backoff: SchedulerBackoff;
  timeout: number;
  alertOnFailure: boolean;
  paused: boolean;
}

interface EditSchedulerModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: SchedulerFormPayload) => void;
  jobName: string;
  initial?: Partial<SchedulerFormPayload>;
  loading?: boolean;
}

const CADENCE_OPTIONS: Array<{ id: SchedulerCadence; label: string }> = [
  { id: 'every_5m', label: 'Every 5 min' },
  { id: 'every_hour', label: 'Every hour' },
  { id: 'every_6h', label: 'Every 6 hours' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'custom', label: 'Custom cron' },
];

const QUEUE_OPTIONS = [
  'products-sync',
  'content-sync',
  'analytics-agg',
  'webhook-delivery',
];

const BACKOFF_OPTIONS: Array<{ id: SchedulerBackoff; label: string }> = [
  { id: 'linear', label: 'Linear' },
  { id: 'exponential', label: 'Exponential (1s, 4s, 16s)' },
];

const DEFAULT_FORM: SchedulerFormPayload = {
  cadence: 'every_hour',
  customCron: '',
  queue: 'products-sync',
  maxRetries: 3,
  backoff: 'exponential',
  timeout: 60,
  alertOnFailure: true,
  paused: false,
};

export function EditSchedulerModal({
  open,
  onClose,
  onSubmit,
  jobName,
  initial,
  loading = false,
}: EditSchedulerModalProps) {
  const [form, setForm] = useState<SchedulerFormPayload>(DEFAULT_FORM);

  useEffect(() => {
    if (open) setForm({ ...DEFAULT_FORM, ...initial });
  }, [open, initial]);

  return (
    <ModalShell open={open} onClose={onClose} size="default" labelledBy="edit-scheduler-title">
      <ModalHeader
        icon={<Clock size={16} />}
        kind={null}
        title={`Configure ${jobName}`}
        subtitle="Scheduled job settings."
        titleId="edit-scheduler-title"
      />
      <ModalBody>
        <FeaturePreviewCallout>
          Scheduler edits ship in v1.1. The form below lets you preview cadence,
          queue, retry, and backoff options so you can tell us which controls
          you need first.
        </FeaturePreviewCallout>
        <div className="field">
          <label htmlFor="sched-cadence">Cadence</label>
          <select
            id="sched-cadence"
            className="input"
            value={form.cadence}
            onChange={(e) =>
              setForm({ ...form, cadence: e.target.value as SchedulerCadence })
            }
          >
            {CADENCE_OPTIONS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        {form.cadence === 'custom' && (
          <div className="field">
            <label htmlFor="sched-cron">Custom cron</label>
            <input
              id="sched-cron"
              className="input mono"
              value={form.customCron}
              onChange={(e) => setForm({ ...form, customCron: e.target.value })}
              placeholder="0 */6 * * *"
            />
            <div className="hint">5-field cron expression (minute, hour, day, month, dow)</div>
          </div>
        )}

        <div className="field-row">
          <div>
            <label htmlFor="sched-queue">Queue</label>
            <select
              id="sched-queue"
              className="input mono"
              value={form.queue}
              onChange={(e) => setForm({ ...form, queue: e.target.value })}
            >
              {QUEUE_OPTIONS.map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="sched-retries">Max retries</label>
            <input
              id="sched-retries"
              type="number"
              min={0}
              max={10}
              className="input mono tnum"
              value={form.maxRetries}
              onChange={(e) =>
                setForm({ ...form, maxRetries: Number(e.target.value) || 0 })
              }
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="sched-backoff">Backoff</label>
          <select
            id="sched-backoff"
            className="input"
            value={form.backoff}
            onChange={(e) =>
              setForm({ ...form, backoff: e.target.value as SchedulerBackoff })
            }
          >
            {BACKOFF_OPTIONS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="sched-timeout">
            Timeout · <span className="mono tnum">{form.timeout}s</span>
          </label>
          <input
            id="sched-timeout"
            type="range"
            min={10}
            max={300}
            step={5}
            value={form.timeout}
            onChange={(e) => setForm({ ...form, timeout: Number(e.target.value) })}
            className="w-full"
          />
          <div className="flex justify-between text-[10.5px] mono text-fg-subtle">
            <span>10s</span>
            <span>300s</span>
          </div>
        </div>

        <label
          className="flex items-center gap-2 text-[12.5px]"
          style={{ color: 'var(--fg-muted)' }}
        >
          <input
            type="checkbox"
            checked={form.alertOnFailure}
            onChange={(e) => setForm({ ...form, alertOnFailure: e.target.checked })}
          />
          <span>Alert on failure via email</span>
        </label>
      </ModalBody>
      <ModalFooter
        primaryLabel="Save changes"
        onPrimary={() => onSubmit(form)}
        onCancel={onClose}
        primaryDisabled
        primaryLoading={loading}
        extra={
          <button
            type="button"
            className="btn btn-ghost"
            disabled
            title="Pause/resume endpoint ships in v1.1"
            onClick={() => setForm({ ...form, paused: !form.paused })}
          >
            {form.paused ? 'Resume job' : 'Pause job'}
          </button>
        }
      />
    </ModalShell>
  );
}
