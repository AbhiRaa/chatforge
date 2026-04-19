import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  PauseCircle,
  Play,
  Plug,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  Timer,
} from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  LoadingSkeleton,
  Modal,
  PageHeader,
  StatTile,
  StatTileGrid,
  Table,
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

export function SchedulersPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [helpOpen, setHelpOpen] = useState(false);
  const [pending, setPending] = useState<ConfirmAction | null>(null);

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
      // Catch the active/waiting transition for snappy "Running…" feedback.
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
      <div>
        <PageHeader title="Schedulers" />
        <LoadingSkeleton variant="page" />
      </div>
    );
  }

  if (schedulersQuery.isError) {
    return (
      <div>
        <PageHeader title="Schedulers" />
        <ErrorBanner
          message={(schedulersQuery.error as Error)?.message}
          onRetry={() => schedulersQuery.refetch()}
        />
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
    <div className="p-6">
      <PageHeader
        title="Schedulers"
        subtitle="Background jobs & queue health"
        titleAddon={
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="text-gray-400 hover:text-gray-600 transition-colors"
            aria-label="What does each scheduler do?"
            title="What does each scheduler do?"
          >
            <HelpCircle size={18} />
          </button>
        }
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={14} />}
            onClick={() => {
              schedulersQuery.refetch();
              deadLettersQuery.refetch();
            }}
          >
            Refresh
          </Button>
        }
      />

      <StatTileGrid count={4}>
        <StatTile
          icon={<Activity size={18} className="text-indigo-600" />}
          iconBg="bg-indigo-100"
          label="Active"
          value={formatNumber(summary.totalActive)}
          sub="Jobs running now"
        />
        <StatTile
          icon={<Clock size={18} className="text-blue-600" />}
          iconBg="bg-blue-100"
          label="Waiting"
          value={formatNumber(summary.totalWaiting)}
          sub="Queued for execution"
        />
        <StatTile
          icon={<AlertTriangle size={18} className="text-amber-600" />}
          iconBg="bg-amber-100"
          label="Failed"
          value={formatNumber(summary.totalFailed)}
          sub="Retryable failures"
          emphasis="amber"
          accent="amber"
        />
        <StatTile
          icon={<ShieldAlert size={18} className="text-red-600" />}
          iconBg="bg-red-100"
          label="Dead letters"
          value={formatNumber(summary.deadLetters)}
          sub="Webhooks past max retries"
          emphasis="red"
        />
      </StatTileGrid>

      <p className="text-xs text-gray-500 flex items-center gap-1.5 -mt-3 mb-6">
        <Clock size={12} />
        Updated {formatRelative(schedulersQuery.dataUpdatedAt)} — refreshes every 15s
      </p>

      <Card className="mb-6">
        <CardHeader
          icon={<Timer size={20} className="text-indigo-600" />}
          iconBg="bg-indigo-100"
          title="Background jobs"
          subtitle="Every scheduled queue and its current state"
        />
        <div className="mt-4 rounded-lg border border-gray-200 overflow-hidden">
          <Table>
            <Table.Head>
              <Table.Row>
                <Table.HeaderCell className="min-w-[180px]">Job</Table.HeaderCell>
                <Table.HeaderCell>Cadence</Table.HeaderCell>
                <Table.HeaderCell>Last run</Table.HeaderCell>
                <Table.HeaderCell>Status</Table.HeaderCell>
                <Table.HeaderCell className="text-right">Waiting</Table.HeaderCell>
                <Table.HeaderCell className="text-right">Active</Table.HeaderCell>
                <Table.HeaderCell className="text-right">Failed</Table.HeaderCell>
                <Table.HeaderCell className="text-right">Actions</Table.HeaderCell>
              </Table.Row>
            </Table.Head>
            <Table.Body>
              {schedulers.map((s) => (
                <SchedulerRow
                  key={s.id}
                  scheduler={s}
                  running={runMutation.isPending && runMutation.variables === s.id}
                  retrying={retryMutation.isPending && retryMutation.variables === s.id}
                  onRun={() => setPending({ kind: 'run', scheduler: s })}
                  onRetry={() => setPending({ kind: 'retry', scheduler: s })}
                  onConnect={() => navigate('/integrations')}
                />
              ))}
            </Table.Body>
          </Table>
        </div>
      </Card>

      <Card>
        <CardHeader
          icon={<ShieldAlert size={20} className="text-red-600" />}
          iconBg="bg-red-100"
          title="Webhook dead letters"
          subtitle="Leads whose webhook delivery failed past the retry budget"
        />
        <div className="mt-4">
          {deadLettersQuery.isLoading ? (
            <LoadingSkeleton variant="table" count={3} />
          ) : deadLetters.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="No dead letters"
              description="Every lead webhook has either delivered or is still retrying."
            />
          ) : (
            <div className="rounded-lg border border-gray-200 overflow-hidden">
              <Table>
                <Table.Head>
                  <Table.Row>
                    <Table.HeaderCell>Lead</Table.HeaderCell>
                    <Table.HeaderCell>Error</Table.HeaderCell>
                    <Table.HeaderCell>Failed at</Table.HeaderCell>
                    <Table.HeaderCell className="text-right">Retries</Table.HeaderCell>
                    <Table.HeaderCell className="text-right">Actions</Table.HeaderCell>
                  </Table.Row>
                </Table.Head>
                <Table.Body>
                  {deadLetters.map((lead) => (
                    <Table.Row key={lead.id}>
                      <Table.Cell>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-gray-900 truncate">
                            {lead.name ?? lead.email ?? lead.phone ?? lead.id}
                          </div>
                          <div className="text-xs text-gray-500 truncate">
                            {lead.email ?? lead.phone ?? lead.organization ?? '—'}
                          </div>
                        </div>
                      </Table.Cell>
                      <Table.Cell className="text-gray-600">
                        <span
                          className="block max-w-[360px] truncate"
                          title={lead.lastError ?? undefined}
                        >
                          {lead.lastError ?? '—'}
                        </span>
                      </Table.Cell>
                      <Table.Cell className="whitespace-nowrap text-gray-600">
                        {formatRelative(lead.lastAttemptAt)}
                      </Table.Cell>
                      <Table.Cell className="text-right">
                        {formatNumber(lead.retryCount)}
                      </Table.Cell>
                      <Table.Cell className="text-right">
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<RotateCw size={12} />}
                          loading={
                            replayMutation.isPending && replayMutation.variables === lead.id
                          }
                          onClick={() => setPending({ kind: 'replay', lead })}
                        >
                          Replay
                        </Button>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table>
            </div>
          )}
        </div>
      </Card>

      <Modal open={helpOpen} onClose={() => setHelpOpen(false)} title="About the schedulers" size="lg">
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            These background jobs keep ChatForge's data fresh and deliver leads to your
            external systems. Schedule cadence lives in code — this page is for visibility
            and safe manual re-triggers.
          </p>
          <ul className="space-y-3">
            {schedulers.map((s) => (
              <li key={s.id} className="border border-gray-200 rounded-lg p-3">
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="text-sm font-medium text-gray-900">{s.label}</span>
                  <span className="text-xs text-gray-500">{s.cadence}</span>
                  <span className="text-xs text-gray-400">· scope: {s.scope}</span>
                </div>
                <p className="text-sm text-gray-600 mt-1">{s.description}</p>
              </li>
            ))}
          </ul>
        </div>
      </Modal>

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
            ? `This will re-enqueue up to 100 failed jobs from the ${pending.scheduler.label} queue. Each job re-uses its original data and attempt budget.`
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
              }. The lead's webhook status will move to "queued" until delivery completes.`
            : ''
        }
        confirmLabel="Replay"
        loading={replayMutation.isPending}
      />
    </div>
  );
}

interface SchedulerRowProps {
  scheduler: Scheduler;
  running: boolean;
  retrying: boolean;
  onRun: () => void;
  onRetry: () => void;
  onConnect: () => void;
}

function SchedulerRow({
  scheduler,
  running,
  retrying,
  onRun,
  onRetry,
  onConnect,
}: SchedulerRowProps) {
  return (
    <Table.Row>
      <Table.Cell className="align-top">
        <div className="text-sm font-medium text-gray-900">{scheduler.label}</div>
      </Table.Cell>
      <Table.Cell className="text-gray-600 whitespace-nowrap align-top">
        <div>{scheduler.cadence}</div>
        {scheduler.nextRunAt && (
          <div className="text-xs text-gray-400 mt-0.5">
            next {formatUntil(scheduler.nextRunAt)}
          </div>
        )}
      </Table.Cell>
      <Table.Cell className="text-gray-600 whitespace-nowrap align-top">
        {formatRelative(scheduler.lastRunAt)}
      </Table.Cell>
      <Table.Cell className="align-top">
        <StatusBadge scheduler={scheduler} />
      </Table.Cell>
      <Table.Cell className="text-right align-top">
        {formatNumber(scheduler.counts.waiting)}
      </Table.Cell>
      <Table.Cell className="text-right align-top">
        {formatNumber(scheduler.counts.active)}
      </Table.Cell>
      <Table.Cell
        className={`text-right align-top ${
          scheduler.counts.failed > 0 ? 'text-amber-700 font-medium' : ''
        }`}
      >
        {formatNumber(scheduler.counts.failed)}
      </Table.Cell>
      <Table.Cell className="text-right align-top">
        <div className="flex items-center justify-end gap-2">
          <RunButton
            scheduler={scheduler}
            starting={running}
            onClick={onRun}
            onConnect={onConnect}
          />
          <Button
            size="sm"
            variant="secondary"
            icon={<RotateCw size={12} />}
            disabled={scheduler.counts.failed === 0}
            loading={retrying}
            onClick={onRetry}
            title={
              scheduler.counts.failed === 0
                ? 'No failed jobs to retry'
                : `Retry ${scheduler.counts.failed} failed`
            }
          >
            Retry
          </Button>
        </div>
      </Table.Cell>
    </Table.Row>
  );
}

interface RunButtonProps {
  scheduler: Scheduler;
  starting: boolean;
  onClick: () => void;
  onConnect: () => void;
}

function RunButton({ scheduler, starting, onClick, onConnect }: RunButtonProps) {
  if (!scheduler.canRunNow) {
    return (
      <Button
        size="sm"
        variant="primary"
        icon={<Play size={12} />}
        disabled
        title="Event-driven — cannot be run manually"
      >
        Run
      </Button>
    );
  }

  if (scheduler.requiresIntegration && !scheduler.integrationConnected) {
    const platform =
      scheduler.requiresIntegration === 'WOOCOMMERCE' ? 'WooCommerce' : scheduler.requiresIntegration;
    return (
      <Button
        size="sm"
        variant="secondary"
        icon={<Plug size={12} />}
        onClick={onConnect}
        title={`${platform} is not connected — click to open Integrations`}
      >
        Connect
      </Button>
    );
  }

  if (starting) {
    return (
      <Button size="sm" variant="primary" loading disabled>
        Starting…
      </Button>
    );
  }

  const isActive = scheduler.counts.active > 0;
  const isQueued = !isActive && scheduler.counts.waiting > 0;

  if (isActive) {
    return (
      <Button
        size="sm"
        variant="primary"
        icon={<Loader2 size={12} className="animate-spin" />}
        disabled
        title={`${scheduler.counts.active} job${scheduler.counts.active === 1 ? '' : 's'} currently processing`}
      >
        Running…
      </Button>
    );
  }

  if (isQueued) {
    return (
      <Button
        size="sm"
        variant="primary"
        icon={<Clock size={12} />}
        disabled
        title={`${scheduler.counts.waiting} job${scheduler.counts.waiting === 1 ? '' : 's'} waiting to start`}
      >
        Queued
      </Button>
    );
  }

  return (
    <Button
      size="sm"
      variant="primary"
      icon={<Play size={12} />}
      onClick={onClick}
      title={`Run ${scheduler.label} now`}
    >
      Run
    </Button>
  );
}

function StatusBadge({ scheduler }: { scheduler: Scheduler }) {
  if (scheduler.paused) {
    return (
      <Badge variant="error" className="gap-1">
        <PauseCircle size={12} /> Paused
      </Badge>
    );
  }
  if (scheduler.counts.failed > 0) {
    return (
      <span title={scheduler.lastError ?? undefined}>
        <Badge variant="warning" className="gap-1">
          <AlertTriangle size={12} />
          {scheduler.counts.failed} failed
        </Badge>
      </span>
    );
  }
  if (scheduler.lastRunStatus === 'success') {
    return (
      <Badge variant="success" className="gap-1">
        <CheckCircle2 size={12} /> Healthy
      </Badge>
    );
  }
  if (scheduler.lastRunStatus === 'failed') {
    return (
      <span title={scheduler.lastError ?? undefined}>
        <Badge variant="error" className="gap-1">
          <AlertTriangle size={12} /> Last failed
        </Badge>
      </span>
    );
  }
  return <Badge variant="neutral">Idle</Badge>;
}

function CardHeader({
  icon,
  iconBg,
  title,
  subtitle,
}: {
  icon: ReactNode;
  iconBg: string;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className={`w-10 h-10 rounded-lg ${iconBg} flex items-center justify-center shrink-0`}>
        {icon}
      </div>
      <div className="min-w-0">
        <h3 className="font-medium text-gray-900">{title}</h3>
        <p className="text-sm text-gray-500">{subtitle}</p>
      </div>
    </div>
  );
}

function formatUntil(iso: string): string {
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return '—';
  const diff = target - Date.now();
  if (diff <= 0) return 'due now';
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `in ${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `in ${min} min`;
  const hr = Math.floor(min / 60);
  if (hr < 24) {
    const remMin = min - hr * 60;
    return remMin > 0 ? `in ${hr}h ${remMin}m` : `in ${hr}h`;
  }
  const day = Math.floor(hr / 24);
  return `in ${day}d`;
}

function extractError(err: unknown, fallback: string): string {
  if (typeof err === 'object' && err !== null) {
    const maybeResp = (err as { response?: { data?: { message?: string; error?: string } } }).response;
    const msg = maybeResp?.data?.message ?? maybeResp?.data?.error;
    if (typeof msg === 'string' && msg.length > 0) return msg;
    const raw = (err as { message?: string }).message;
    if (typeof raw === 'string' && raw.length > 0) return raw;
  }
  return fallback;
}
