import { useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../../api/client.js';
import { useToast } from '../ui/index.js';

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

function isValidTime(t: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}

function windowValidationError(w: HourWindow): string | undefined {
  if (!isValidTime(w.start) || !isValidTime(w.end)) return 'Use HH:mm (24-hour)';
  if (w.start >= w.end) return 'End must be after start';
  return undefined;
}

export function BotScheduleSection() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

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
          <div className="text-[13.5px] mt-1 text-fg-muted">
            Control when the bot answers visitors. Outside these hours, your out-of-hours
            behavior runs instead of the LLM.
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-[12.5px] text-fg-muted shrink-0">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => {
              setDraft((d) => ({ ...d, enabled: e.target.checked }));
              setIsDirty(true);
            }}
          />
          <span>{draft.enabled ? 'Enabled' : 'Disabled'}</span>
        </label>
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
              <p className="hint mt-1">
                Start/end times are interpreted in this timezone.
              </p>
            </div>
          </div>

          <div className="space-y-2 mb-5">
            <div className="text-[12.5px] text-fg-muted">Operating hours (max 3 windows per day)</div>
            <div className="rounded-md border border-line divide-y divide-line">
              {DAY_LABELS.map((label, dayIdx) => {
                const dayWindows = draft.hoursOfOperation
                  .map((w, i) => ({ window: w, index: i }))
                  .filter((x) => x.window.day === dayIdx);
                return (
                  <div key={dayIdx} className="flex items-start gap-3 p-3">
                    <div className="w-12 text-[13px] font-medium text-fg shrink-0 pt-1">
                      {label}
                    </div>
                    <div className="flex-1 space-y-2">
                      {dayWindows.length === 0 && (
                        <div className="text-[12px] text-fg-subtle italic">Closed</div>
                      )}
                      {dayWindows.map(({ window: w, index }) => (
                        <div key={index} className="flex items-center gap-2">
                          <input
                            type="time"
                            className="input mono"
                            style={{ width: 110 }}
                            value={w.start}
                            onChange={(e) => updateWindow(index, { start: e.target.value })}
                            disabled={disabled}
                          />
                          <span className="text-fg-subtle">→</span>
                          <input
                            type="time"
                            className="input mono"
                            style={{ width: 110 }}
                            value={w.end}
                            onChange={(e) => updateWindow(index, { end: e.target.value })}
                            disabled={disabled}
                          />
                          <button
                            type="button"
                            className="p-1.5 text-fg-subtle hover:text-[color:var(--danger)]"
                            onClick={() => removeWindow(index)}
                            aria-label={`Remove window for ${label}`}
                            disabled={disabled}
                          >
                            <Trash2 size={14} />
                          </button>
                          {windowErrors[index] && (
                            <span className="text-[11.5px] text-[color:var(--danger)]">
                              {windowErrors[index]}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost shrink-0"
                      onClick={() => addWindow(dayIdx)}
                      disabled={disabled || dayWindows.length >= 3}
                    >
                      <Plus size={12} /> Window
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mb-5">
            <label className="text-[12.5px] text-fg-muted" htmlFor="bot-schedule-msg">
              Out-of-hours message
            </label>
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
            <div className="hint text-right mono tnum">
              {draft.outOfHoursMessage.length}/{MESSAGE_MAX}
            </div>
          </div>

          <div className="mb-2">
            <div className="text-[12.5px] text-fg-muted mb-2">Out-of-hours behavior</div>
            <div className="space-y-2">
              {BEHAVIORS.map((b) => (
                <label
                  key={b.id}
                  className="flex items-start gap-2 p-3 rounded-md border border-line cursor-pointer hover:bg-bg-sunken"
                  style={
                    draft.outOfHoursBehavior === b.id
                      ? { borderColor: 'var(--accent)', background: 'var(--accent-weak)' }
                      : undefined
                  }
                >
                  <input
                    type="radio"
                    className="mt-1"
                    name="out-of-hours-behavior"
                    checked={draft.outOfHoursBehavior === b.id}
                    onChange={() => {
                      setDraft((d) => ({ ...d, outOfHoursBehavior: b.id }));
                      setIsDirty(true);
                    }}
                    disabled={disabled}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-[13.5px] font-medium text-fg">{b.label}</div>
                    <div className="text-[12.5px] text-fg-muted">{b.description}</div>
                  </div>
                </label>
              ))}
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
          disabled={!isDirty || hasErrors || saveMutation.isPending}
          onClick={() => saveMutation.mutate(draft)}
        >
          {saveMutation.isPending ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </section>
  );
}
