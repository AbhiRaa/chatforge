import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  RefreshCw,
  RotateCw,
  Play,
  Clock,
  Loader2,
  Plug,
  Info,
} from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  ConfirmModal,
  LoadingSkeleton,
  Popover,
  SectionHeader,
  KpiCell,
  useToast,
} from '../components/ui/index.js';
import { formatNumber, formatRelative } from '../lib/format.js';

type Scope = 'tenant' | 'global' | 'none';
type LastRunStatus = 'success' | 'failed' | 'unknown';
type RequiresIntegration = 'WOOCOMMERCE' | null;

interface Scheduler {
  id: string;
  queue: string;
  label: string;
  description: string;
  cadence: string;
  scope: Scope;
  canRunNow: boolean;
  requiresIntegration: RequiresIntegration;
  integrationConnected: boolean;
  paused: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastRunStatus: LastRunStatus;
  lastError: string | null;
  counts: {
    waiting: number;
    active: number;
    delayed: number;
    failed: number;
    completed: number;
  };
}

interface SchedulersResponse {
  schedulers: Scheduler[];
  summary: {
    totalWaiting: number;
    totalActive: number;
    totalFailed: number;
    deadLetters: number;
  };
}

interface DeadLetter {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  organization: string | null;
  retryCount: number;
  lastError: string | null;
  lastAttemptAt: string | null;
  createdAt: string;
}

interface DeadLettersResponse {
  items: DeadLetter[];
}

type ConfirmAction =
  | { kind: 'run'; scheduler: Scheduler }
  | { kind: 'retry'; scheduler: Scheduler }
  | { kind: 'replay'; lead: DeadLetter };

function statusChip(s: Scheduler): { label: string; cls: string; title?: string } {
  if (s.paused) return { label: 'paused', cls: 'chip chip-warn' };
  if (s.counts.active > 0) return { label: 'active', cls: 'chip chip-accent' };
  if (s.counts.failed > 0) {
    return {
      label: `${s.counts.failed} failed`,
      cls: 'chip chip-warn',
      title: s.lastError ?? undefined,
    };
  }
  if (s.lastRunStatus === 'success') return { label: 'healthy', cls: 'chip chip-success' };
  if (s.lastRunStatus === 'failed') {
    return { label: 'last failed', cls: 'chip chip-danger', title: s.lastError ?? undefined };
  }
  return { label: 'idle', cls: 'chip' };
}

function extractError(err: unknown, fallback: string): string {
  if (typeof err === 'object' && err !== null) {
    const maybeResp = (err as { response?: { data?: { message?: string; error?: string } } })
      .response;
    const msg = maybeResp?.data?.message ?? maybeResp?.data?.error;
    if (typeof msg === 'string' && msg.length > 0) return msg;
    const raw = (err as { message?: string }).message;
    if (typeof raw === 'string' && raw.length > 0) return raw;
  }
  return fallback;
}

function formatUntil(iso: string | null): string {
  if (!iso) return '—';
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return '—';
  const diff = target - Date.now();
  if (diff <= 0) return 'due now';
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `in ${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `in ${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) {
    const remMin = min - hr * 60;
    return remMin > 0 ? `in ${hr}h ${remMin}m` : `in ${hr}h`;
  }
  const day = Math.floor(hr / 24);
  return `in ${day}d`;
}

export function SchedulersPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [pending, setPending] = useState<ConfirmAction | null>(null);
  const [openDescFor, setOpenDescFor] = useState<string | null>(null);

  const schedulersQuery = useQuery<SchedulersResponse>({
    queryKey: ['schedulers'],
    queryFn: () => api.get('/admin/schedulers').then((r) => r.data),
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });

  const deadLettersQuery = useQuery<DeadLettersResponse>({
    queryKey: ['schedulers', 'dead-letters'],
    queryFn: () => api.get('/admin/schedulers/dead-letters').then((r) => r.data),
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });

  const runMutation = useMutation({
    mutationFn: (id: string) =>
      api.post(`/admin/schedulers/${id}/run`).then((r) => r.data as { jobId: string }),
    onSuccess: (_data, id) => {
      toast.success(`Triggered ${id}`);
      qc.invalidateQueries({ queryKey: ['schedulers'] });
      window.setTimeout(() => {
        qc.invalidateQueries({ queryKey: ['schedulers'] });
      }, 1500);
    },
    onError: (err: unknown) => {
      toast.error(extractError(err, 'Failed to trigger job'));
    },
  });

  const retryMutation = useMutation({
    mutationFn: (id: string) =>
      api
        .post(`/admin/schedulers/${id}/retry-failed`)
        .then((r) => r.data as { retried: number }),
    onSuccess: (data, id) => {
      if (data.retried === 0) {
        toast.warning(`Nothing to retry in ${id}`);
      } else {
        toast.success(`Retried ${data.retried} job${data.retried === 1 ? '' : 's'}`);
      }
      qc.invalidateQueries({ queryKey: ['schedulers'] });
    },
    onError: (err: unknown) => {
      toast.error(extractError(err, 'Failed to retry jobs'));
    },
  });

  const replayMutation = useMutation({
    mutationFn: (leadId: string) =>
      api.post(`/admin/schedulers/dead-letters/${leadId}/replay`).then((r) => r.data),
    onSuccess: () => {
      toast.success('Webhook re-queued');
      qc.invalidateQueries({ queryKey: ['schedulers'] });
    },
    onError: (err: unknown) => {
      toast.error(extractError(err, 'Failed to replay webhook'));
    },
  });

  if (schedulersQuery.isLoading) {
    return (
      <div className="cf-page">
        <SectionHeader kicker="Operate" title="Schedulers" />
        <div className="px-8 py-6">
          <LoadingSkeleton variant="page" />
        </div>
      </div>
    );
  }

  if (schedulersQuery.isError) {
    return (
      <div className="cf-page">
        <SectionHeader kicker="Operate" title="Schedulers" />
        <div className="px-8 py-6">
          <ErrorBanner
            message={(schedulersQuery.error as Error)?.message}
            onRetry={() => schedulersQuery.refetch()}
          />
        </div>
      </div>
    );
  }

  const { schedulers, summary } = schedulersQuery.data ?? {
    schedulers: [],
    summary: { totalWaiting: 0, totalActive: 0, totalFailed: 0, deadLetters: 0 },
  };
  const deadLetters = deadLettersQuery.data?.items ?? [];

  const confirm = () => {
    if (!pending) return;
    if (pending.kind === 'run') {
      runMutation.mutate(pending.scheduler.id);
    } else if (pending.kind === 'retry') {
      retryMutation.mutate(pending.scheduler.id);
    } else if (pending.kind === 'replay') {
      replayMutation.mutate(pending.lead.id);
    }
    setPending(null);
  };

  return (
    <div className="cf-page">
      <SectionHeader
        kicker="Operate"
        title="Schedulers"
        subtitle="Background jobs, retries, and queues"
        actions={
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              schedulersQuery.refetch();
              deadLettersQuery.refetch();
            }}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        }
      />

      <div className="px-8 py-6 space-y-6">
        {/* KPI strip */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <KpiCell
            kicker="Waiting"
            value={formatNumber(summary.totalWaiting)}
            sub="queued for execution"
          />
          <KpiCell
            kicker="Active"
            value={formatNumber(summary.totalActive)}
            sub="running now"
          />
          <KpiCell
            kicker="Failed · 24h"
            value={formatNumber(summary.totalFailed)}
            sub={summary.totalFailed > 0 ? 'needs attention' : 'all green'}
            danger={summary.totalFailed > 0}
          />
          <KpiCell
            kicker="Dead letters"
            value={formatNumber(summary.deadLetters)}
            sub={summary.deadLetters > 0 ? 'retry exhausted' : 'none'}
            danger={summary.deadLetters > 0}
          />
        </section>

        {/* Jobs table */}
        <section className="cf-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-line">
            <div className="lbl">Jobs</div>
            <div className="text-[14.5px] font-medium mt-0.5">
              Every scheduled queue and its current state
            </div>
          </div>
          <table className="w-full text-[13px] table-fixed">
            <colgroup>
              <col style={{ width: '28%' }} />
              <col style={{ width: '18%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '14%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '4%' }} />
            </colgroup>
            <thead className="bg-bg-sunken">
              <tr className="text-[10.5px] mono uppercase tracking-wider text-fg-subtle">
                <th className="text-left font-normal px-5 py-2.5">Name</th>
                <th className="text-left font-normal py-2.5">Cadence</th>
                <th className="text-left font-normal py-2.5">Status</th>
                <th className="text-left font-normal py-2.5">Queue</th>
                <th className="text-right font-normal py-2.5">Last run</th>
                <th className="text-right font-normal py-2.5">Next run</th>
                <th className="text-right font-normal px-5 py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {schedulers.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-5 py-10 text-center text-[13px] text-fg-subtle"
                  >
                    No schedulers registered.
                  </td>
                </tr>
              ) : (
                schedulers.map((s) => {
                  const chip = statusChip(s);
                  return (
                    <tr key={s.id} className="hover:bg-bg-sunken">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="mono text-[12.5px] text-fg truncate">
                            {s.label}
                          </div>
                          <DescriptionTooltip
                            schedulerId={s.id}
                            description={s.description}
                            open={openDescFor === s.id}
                            onToggle={() =>
                              setOpenDescFor((prev) => (prev === s.id ? null : s.id))
                            }
                            onClose={() => setOpenDescFor(null)}
                          />
                        </div>
                      </td>
                      <td className="py-3 text-fg-muted">{s.cadence}</td>
                      <td className="py-3">
                        <span className={chip.cls} title={chip.title}>
                          {chip.label}
                        </span>
                      </td>
                      <td className="py-3 mono text-[11.5px] text-fg-subtle truncate">
                        {s.queue}
                      </td>
                      <td className="py-3 text-right mono tnum text-[11.5px] text-fg-subtle whitespace-nowrap">
                        {formatRelative(s.lastRunAt)}
                      </td>
                      <td className="py-3 text-right mono tnum text-[11.5px] text-fg-subtle whitespace-nowrap">
                        {s.nextRunAt ? formatUntil(s.nextRunAt) : '—'}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <ActionButtons
                            scheduler={s}
                            running={
                              runMutation.isPending && runMutation.variables === s.id
                            }
                            retrying={
                              retryMutation.isPending && retryMutation.variables === s.id
                            }
                            onRun={() => setPending({ kind: 'run', scheduler: s })}
                            onRetry={() => setPending({ kind: 'retry', scheduler: s })}
                            onConnect={() => navigate('/integrations')}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </section>

        {/* Dead letters card */}
        <section className="cf-card p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="lbl">Dead letters</div>
              <div className="text-[14px] font-medium mt-0.5">
                Webhook retries exhausted
              </div>
            </div>
          </div>
          {deadLettersQuery.isLoading ? (
            <LoadingSkeleton variant="table" count={3} />
          ) : deadLetters.length === 0 ? (
            <p className="text-[13px] text-fg-subtle py-4">
              Every lead webhook has either delivered or is still retrying.
            </p>
          ) : (
            <ul className="divide-y divide-line text-[13px]">
              {deadLetters.map((lead) => (
                <li
                  key={lead.id}
                  className="py-2.5 flex items-center gap-3 flex-wrap"
                >
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-fg truncate">
                      {lead.name ?? lead.email ?? lead.phone ?? lead.id}
                    </div>
                    <div className="text-[11.5px] text-fg-subtle truncate max-w-[420px]">
                      {lead.email ?? lead.phone ?? lead.organization ?? '—'}
                      {lead.lastError ? ` · ${lead.lastError}` : ''}
                    </div>
                  </div>
                  <span className="text-[11.5px] mono text-fg-subtle whitespace-nowrap">
                    {formatRelative(lead.lastAttemptAt)} · {lead.retryCount} retries
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost h-8 w-8 p-0"
                    onClick={() => setPending({ kind: 'replay', lead })}
                    title="Retry webhook"
                    aria-label="Retry webhook"
                  >
                    <RotateCw size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <ConfirmModal
        open={pending?.kind === 'run'}
        onClose={() => setPending(null)}
        onConfirm={confirm}
        title={pending?.kind === 'run' ? `Run ${pending.scheduler.label} now?` : 'Run now?'}
        description={
          pending?.kind === 'run'
            ? `This enqueues ${pending.scheduler.label} immediately. ${
                pending.scheduler.scope === 'tenant'
                  ? 'It will run for your tenant.'
                  : 'It runs across all tenants.'
              }`
            : ''
        }
        confirmLabel="Run now"
        loading={runMutation.isPending}
      />

      <ConfirmModal
        open={pending?.kind === 'retry'}
        onClose={() => setPending(null)}
        onConfirm={confirm}
        title={
          pending?.kind === 'retry'
            ? `Retry failed jobs in ${pending.scheduler.label}?`
            : 'Retry failed?'
        }
        description={
          pending?.kind === 'retry'
            ? `This will re-enqueue up to 100 failed jobs from the ${pending.scheduler.label} queue.`
            : ''
        }
        confirmLabel="Retry failed"
        loading={retryMutation.isPending}
      />

      <ConfirmModal
        open={pending?.kind === 'replay'}
        onClose={() => setPending(null)}
        onConfirm={confirm}
        title="Replay webhook?"
        description={
          pending?.kind === 'replay'
            ? `Re-enqueue the webhook for ${
                pending.lead.name ?? pending.lead.email ?? pending.lead.id
              }.`
            : ''
        }
        confirmLabel="Replay"
        loading={replayMutation.isPending}
      />

    </div>
  );
}

interface DescriptionTooltipProps {
  schedulerId: string;
  description: string;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
}

function DescriptionTooltip({
  schedulerId,
  description,
  open,
  onToggle,
  onClose,
}: DescriptionTooltipProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        className="text-fg-subtle hover:text-fg transition-colors"
        onClick={onToggle}
        aria-label={`About ${schedulerId}`}
        aria-expanded={open}
      >
        <Info size={13} />
      </button>
      <Popover
        open={open}
        onClose={onClose}
        triggerRef={triggerRef}
        align="start"
        width={280}
      >
        <p className="text-[12px] leading-snug text-fg-muted">{description}</p>
      </Popover>
    </div>
  );
}

interface ActionProps {
  scheduler: Scheduler;
  running: boolean;
  retrying: boolean;
  onRun: () => void;
  onRetry: () => void;
  onConnect: () => void;
}

function ActionButtons({
  scheduler,
  running,
  retrying,
  onRun,
  onRetry,
  onConnect,
}: ActionProps) {
  if (
    scheduler.requiresIntegration &&
    !scheduler.integrationConnected
  ) {
    return (
      <button
        type="button"
        className="btn btn-ghost h-8 w-8 p-0"
        onClick={onConnect}
        title="Integration not connected — connect"
        aria-label="Connect integration"
      >
        <Plug size={14} />
      </button>
    );
  }

  const isActive = scheduler.counts.active > 0;
  const isQueued = !isActive && scheduler.counts.waiting > 0;

  let runIcon = <Play size={14} />;
  let runLabel = 'Run now';
  let runDisabled = !scheduler.canRunNow || running;

  if (running) {
    runIcon = <Loader2 size={14} className="animate-spin" />;
    runLabel = 'Starting…';
    runDisabled = true;
  } else if (isActive) {
    runIcon = <Loader2 size={14} className="animate-spin" />;
    runLabel = `${scheduler.counts.active} job${
      scheduler.counts.active === 1 ? '' : 's'
    } currently processing`;
    runDisabled = true;
  } else if (isQueued) {
    runIcon = <Clock size={14} />;
    runLabel = 'Queued';
    runDisabled = true;
  } else if (!scheduler.canRunNow) {
    runLabel = 'Event-driven — cannot be run manually';
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost h-8 w-8 p-0"
        onClick={onRun}
        disabled={runDisabled}
        title={runLabel}
        aria-label={runLabel}
      >
        {runIcon}
      </button>
      {scheduler.counts.failed > 0 && (
        <button
          type="button"
          className="btn btn-ghost h-8 w-8 p-0"
          onClick={onRetry}
          disabled={retrying}
          title="Retry failed jobs"
          aria-label="Retry failed jobs"
        >
          <RotateCw size={14} className={retrying ? 'animate-spin' : ''} />
        </button>
      )}
    </>
  );
}
