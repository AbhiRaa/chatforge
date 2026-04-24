import { useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { api } from '../../api/client.js';
import { useToast, ToggleSwitch } from '../ui/index.js';
import { useAuth } from '../../hooks/use-auth.js';
import { canWrite } from '../../lib/role-helpers.js';

export interface HourWindow {
  day: number;
  start: string;
  end: string;
}

export type OutOfHoursBehavior = 'message_only' | 'offer_handoff' | 'capture_lead';

interface BotSchedule {
  id: string;
  tenantId: string;
  enabled: boolean;
  timezone: string;
  hoursOfOperation: HourWindow[];
  outOfHoursMessage: string | null;
  outOfHoursBehavior: OutOfHoursBehavior;
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const TIMEZONES = [
  'UTC',
  'Asia/Kolkata',
  'Asia/Tokyo',
  'Asia/Singapore',
  'Asia/Dubai',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'America/Los_Angeles',
  'America/Denver',
  'America/Chicago',
  'America/New_York',
  'America/Sao_Paulo',
  'Australia/Sydney',
];

const BEHAVIORS: Array<{ id: OutOfHoursBehavior; label: string; description: string }> = [
  {
    id: 'message_only',
    label: 'Show message only',
    description: 'Visitors see your out-of-hours message. No further action.',
  },
  {
    id: 'offer_handoff',
    label: 'Offer WhatsApp handoff',
    description: "Shows the message plus your tenant's WhatsApp button.",
  },
  {
    id: 'capture_lead',
    label: 'Capture lead',
    description: 'Appends a prompt asking for the visitor’s email or phone.',
  },
];

const MESSAGE_MAX = 500;

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => h.toString().padStart(2, '0'));
const MINUTE_OPTIONS = ['00', '15', '30', '45'];

interface DraftState {
  enabled: boolean;
  timezone: string;
  hoursOfOperation: HourWindow[];
  outOfHoursMessage: string;
  outOfHoursBehavior: OutOfHoursBehavior;
}

const DEFAULT_DRAFT: DraftState = {
  enabled: false,
  timezone: 'UTC',
  hoursOfOperation: [],
  outOfHoursMessage: '',
  outOfHoursBehavior: 'message_only',
};

function toDraft(schedule: BotSchedule | null | undefined): DraftState {
  if (!schedule) return DEFAULT_DRAFT;
  return {
    enabled: schedule.enabled,
    timezone: schedule.timezone,
    hoursOfOperation: [...schedule.hoursOfOperation],
    outOfHoursMessage: schedule.outOfHoursMessage ?? '',
    outOfHoursBehavior: schedule.outOfHoursBehavior,
  };
}

function parseHHmm(t: string): { hour: string; minute: string } {
  const [h, m] = t.split(':');
  return { hour: h ?? '09', minute: m ?? '00' };
}

function joinHHmm(hour: string, minute: string): string {
  return `${hour}:${minute}`;
}

function windowValidationError(w: HourWindow): string | undefined {
  if (w.start >= w.end) return 'End must be after start';
  return undefined;
}

export function BotScheduleSection() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const isReadOnly = !canWrite(user?.role);

  const { data: schedule, isLoading } = useQuery<BotSchedule | null>({
    queryKey: ['bot-schedule'],
    queryFn: () => api.get('/admin/bot-schedule').then((r) => r.data),
  });

  const [draft, setDraft] = useState<DraftState>(DEFAULT_DRAFT);
  const [isDirty, setIsDirty] = useState(false);

  useEffect(() => {
    if (!isDirty) setDraft(toDraft(schedule));
  }, [schedule, isDirty]);

  const saveMutation = useMutation({
    mutationFn: (payload: DraftState) =>
      api.patch('/admin/bot-schedule', {
        enabled: payload.enabled,
        timezone: payload.timezone,
        hoursOfOperation: payload.hoursOfOperation,
        outOfHoursMessage: payload.outOfHoursMessage.trim() || null,
        outOfHoursBehavior: payload.outOfHoursBehavior,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bot-schedule'] });
      toast.success('Bot schedule saved');
      setIsDirty(false);
    },
    onError: () => {
      toast.error('Failed to save bot schedule');
    },
  });

  const windowErrors = useMemo(
    () => draft.hoursOfOperation.map((w) => windowValidationError(w)),
    [draft.hoursOfOperation],
  );
  const hasErrors = windowErrors.some(Boolean);

  const addWindow = (day: number) => {
    const perDayCount = draft.hoursOfOperation.filter((w) => w.day === day).length;
    if (perDayCount >= 3) return;
    setDraft((d) => ({
      ...d,
      hoursOfOperation: [...d.hoursOfOperation, { day, start: '09:00', end: '17:00' }],
    }));
    setIsDirty(true);
  };

  const removeWindow = (index: number) => {
    setDraft((d) => ({
      ...d,
      hoursOfOperation: d.hoursOfOperation.filter((_, i) => i !== index),
    }));
    setIsDirty(true);
  };

  const updateWindow = (index: number, patch: Partial<HourWindow>) => {
    setDraft((d) => ({
      ...d,
      hoursOfOperation: d.hoursOfOperation.map((w, i) => (i === index ? { ...w, ...patch } : w)),
    }));
    setIsDirty(true);
  };

  const disabled = !draft.enabled;

  return (
    <section id="settings-bot-schedule" className="cf-card p-6">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <div className="lbl">Bot schedule</div>
          <div className="text-[13px] mt-1 text-fg-muted">
            Control when the bot answers visitors. Outside these hours, your out-of-hours
            behavior runs instead of the LLM.
          </div>
        </div>
        <ToggleSwitch
          on={draft.enabled}
          ariaLabel="Enable bot operating hours"
          onChange={(enabled) => {
            setDraft((d) => ({ ...d, enabled }));
            setIsDirty(true);
          }}
        />
      </div>

      {isLoading ? (
        <div className="text-[12.5px] text-fg-subtle">Loading…</div>
      ) : (
        <div className={disabled ? 'opacity-50 pointer-events-none select-none' : ''}>
          <div className="grid grid-cols-2 gap-4 mb-5">
            <div>
              <label className="text-[12.5px] text-fg-muted">Timezone</label>
              <select
                className="input mt-1"
                value={draft.timezone}
                onChange={(e) => {
                  setDraft((d) => ({ ...d, timezone: e.target.value }));
                  setIsDirty(true);
                }}
                disabled={disabled}
              >
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
              <div className="text-[11.5px] text-fg-subtle mt-1">
                Start/end times are interpreted in this timezone.
              </div>
            </div>
          </div>

          <div className="mb-5">
            <div className="flex items-center justify-between mb-2">
              <label className="text-[12.5px] text-fg-muted">Operating hours</label>
              <span className="text-[11px] mono text-fg-subtle">max 3 windows per day</span>
            </div>
            <div className="rounded-md border border-line divide-y divide-line bg-bg">
              {DAY_LABELS.map((label, dayIdx) => {
                const dayWindows = draft.hoursOfOperation
                  .map((w, i) => ({ window: w, index: i }))
                  .filter((x) => x.window.day === dayIdx);
                const atMax = dayWindows.length >= 3;
                return (
                  <div key={dayIdx} className="flex items-start gap-3 px-4 py-3">
                    <div className="w-10 pt-1.5 text-[12px] mono uppercase tracking-wider text-fg-muted shrink-0">
                      {label}
                    </div>
                    <div className="flex-1 flex flex-wrap items-center gap-2">
                      {dayWindows.length === 0 ? (
                        <span className="text-[12.5px] text-fg-subtle italic">Closed</span>
                      ) : (
                        dayWindows.map(({ window: w, index }) => (
                          <WindowPill
                            key={index}
                            window={w}
                            onChange={(patch) => updateWindow(index, patch)}
                            onRemove={() => removeWindow(index)}
                            error={windowErrors[index]}
                            disabled={disabled}
                          />
                        ))
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost shrink-0"
                      onClick={() => addWindow(dayIdx)}
                      disabled={disabled || atMax}
                      title={atMax ? 'Max 3 windows per day' : `Add window for ${label}`}
                    >
                      <Plus size={12} /> Add
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="text-[11.5px] text-fg-subtle mt-2">
              Times are in 15-minute increments. Windows within a day cannot overlap
              midnight — to cover late-evening + early-morning hours, add a window on each
              side.
            </div>
          </div>

          <div className="mb-5">
            <div className="flex items-center justify-between">
              <label className="text-[12.5px] text-fg-muted" htmlFor="bot-schedule-msg">
                Out-of-hours message
              </label>
              <span
                className={`text-[11px] mono ${
                  draft.outOfHoursMessage.length > MESSAGE_MAX
                    ? 'text-[color:var(--warning)]'
                    : 'text-fg-subtle'
                }`}
              >
                {draft.outOfHoursMessage.length} / {MESSAGE_MAX}
              </span>
            </div>
            <textarea
              id="bot-schedule-msg"
              className="input mt-1"
              rows={3}
              maxLength={MESSAGE_MAX}
              placeholder={`e.g. "We're closed right now — we'll get back to you Monday at 9am."`}
              value={draft.outOfHoursMessage}
              onChange={(e) => {
                setDraft((d) => ({ ...d, outOfHoursMessage: e.target.value }));
                setIsDirty(true);
              }}
              disabled={disabled}
            />
          </div>

          <div>
            <label className="text-[12.5px] text-fg-muted">Out-of-hours behavior</label>
            <div className="mt-2 space-y-2">
              {BEHAVIORS.map((b) => {
                const selected = draft.outOfHoursBehavior === b.id;
                return (
                  <label
                    key={b.id}
                    className="flex items-start gap-3 p-3 rounded-md border cursor-pointer transition-colors"
                    style={
                      selected
                        ? {
                            borderColor: 'var(--accent)',
                            background: 'var(--accent-weak)',
                          }
                        : { borderColor: 'var(--line)' }
                    }
                  >
                    <input
                      type="radio"
                      className="mt-1 accent-[color:var(--accent)]"
                      name="out-of-hours-behavior"
                      checked={selected}
                      onChange={() => {
                        setDraft((d) => ({ ...d, outOfHoursBehavior: b.id }));
                        setIsDirty(true);
                      }}
                      disabled={disabled}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-medium text-fg">{b.label}</div>
                      <div className="text-[12.5px] text-fg-muted mt-0.5">{b.description}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={!isDirty || saveMutation.isPending}
          onClick={() => {
            setDraft(toDraft(schedule));
            setIsDirty(false);
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={isReadOnly || !isDirty || hasErrors || saveMutation.isPending}
          title={isReadOnly ? 'Viewers have read-only access' : undefined}
          onClick={() => saveMutation.mutate(draft)}
        >
          {saveMutation.isPending ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </section>
  );
}

interface WindowPillProps {
  window: HourWindow;
  onChange: (patch: Partial<HourWindow>) => void;
  onRemove: () => void;
  error?: string;
  disabled: boolean;
}

/**
 * One editable HH:mm → HH:mm range rendered as a pill-card with two
 * hour/minute select pairs. Mono typography matches the rest of the
 * numeric UI in the app.
 */
function WindowPill({ window: w, onChange, onRemove, error, disabled }: WindowPillProps) {
  const start = parseHHmm(w.start);
  const end = parseHHmm(w.end);
  const errorStyle: React.CSSProperties | undefined = error
    ? { borderColor: 'var(--danger)' }
    : undefined;

  return (
    <div
      className="inline-flex items-center gap-1.5 rounded-md border bg-bg-elev px-2 py-1.5"
      style={errorStyle ?? { borderColor: 'var(--line)' }}
      title={error}
    >
      <TimeSelectPair
        hour={start.hour}
        minute={start.minute}
        onHour={(hour) => onChange({ start: joinHHmm(hour, start.minute) })}
        onMinute={(minute) => onChange({ start: joinHHmm(start.hour, minute) })}
        disabled={disabled}
      />
      <span className="text-fg-subtle text-[12px] mono">→</span>
      <TimeSelectPair
        hour={end.hour}
        minute={end.minute}
        onHour={(hour) => onChange({ end: joinHHmm(hour, end.minute) })}
        onMinute={(minute) => onChange({ end: joinHHmm(end.hour, minute) })}
        disabled={disabled}
      />
      <button
        type="button"
        className="ml-0.5 p-1 rounded text-fg-subtle hover:text-[color:var(--danger)] hover:bg-bg-sunken"
        onClick={onRemove}
        aria-label="Remove window"
        disabled={disabled}
      >
        <X size={12} />
      </button>
    </div>
  );
}

interface TimeSelectPairProps {
  hour: string;
  minute: string;
  onHour: (h: string) => void;
  onMinute: (m: string) => void;
  disabled: boolean;
}

/**
 * Two inline `<select>`s (HH and MM) styled to match the app's `.input`
 * token — consistent rendering across Chrome/Safari/Firefox and replaces
 * the native `<input type="time">` OS chrome.
 */
function TimeSelectPair({ hour, minute, onHour, onMinute, disabled }: TimeSelectPairProps) {
  return (
    <span className="inline-flex items-center">
      <select
        className="mono tnum text-[12.5px] bg-transparent border-0 outline-none px-1 py-0.5 rounded hover:bg-bg-sunken focus:bg-bg-sunken cursor-pointer"
        value={hour}
        onChange={(e) => onHour(e.target.value)}
        disabled={disabled}
        aria-label="Hour"
      >
        {HOUR_OPTIONS.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <span className="text-fg-subtle mono text-[12.5px]">:</span>
      <select
        className="mono tnum text-[12.5px] bg-transparent border-0 outline-none px-1 py-0.5 rounded hover:bg-bg-sunken focus:bg-bg-sunken cursor-pointer"
        value={minute}
        onChange={(e) => onMinute(e.target.value)}
        disabled={disabled}
        aria-label="Minute"
      >
        {MINUTE_OPTIONS.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
    </span>
  );
}
