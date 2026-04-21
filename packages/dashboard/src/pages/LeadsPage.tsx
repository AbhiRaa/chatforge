import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Download, ExternalLink, RefreshCw, Search } from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { exportToCsv } from '../lib/export.js';
import {
  LoadingSkeleton,
  ProgressBar,
  SectionHeader,
  useToast,
} from '../components/ui/index.js';
import {
  ManualLeadModal,
  type ManualLeadPayload,
} from '../components/modals/ManualLeadModal.js';
import { formatNumber } from '../lib/format.js';
import { useAuth } from '../hooks/use-auth.js';
import { canWrite } from '../lib/role-helpers.js';

interface Lead {
  id: string;
  tenantId: string;
  conversationId?: string | null;
  name?: string | null;
  organization?: string | null;
  email?: string | null;
  phone?: string | null;
  interestedProduct?: string | null;
  type: string;
  priority: string;
  tags: string[];
  productInterests: string[];
  visitorId?: string | null;
  source: string;
  webhookStatus: 'none' | 'queued' | 'delivered' | 'failed_retrying' | 'dead';
  webhookRetryCount: number;
  webhookLastError?: string | null;
  webhookLastAttemptAt?: string | null;
  reviewed?: boolean;
  score?: number;
  scoreBreakdown?: Record<string, number | undefined> | null;
  createdAt: string;
}

interface LeadsCounts {
  total: number;
  actionable: number;
  reviewPending: number;
  deadWebhooks: number;
  byType: {
    warm: number;
    contact: number;
    customer: number;
    b2b: number;
    rejected: number;
  };
}

interface LeadsResponse {
  leads: Lead[];
  total: number;
  counts: LeadsCounts;
}

type TabId = 'all' | 'warm' | 'contact' | 'customer' | 'b2b' | 'rejected';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'warm', label: 'Warm' },
  { id: 'contact', label: 'Contact' },
  { id: 'customer', label: 'Customer' },
  { id: 'b2b', label: 'B2B' },
  { id: 'rejected', label: 'Rejected' },
];

const PAGE_SIZE = 20;

function typeChipClass(type: string): string {
  switch (type) {
    case 'warm':
      return 'chip';
    case 'contact':
      return 'chip';
    case 'customer':
      return 'chip chip-success';
    case 'b2b':
      return 'chip chip-accent';
    case 'rejected':
      return 'chip chip-danger';
    default:
      return 'chip';
  }
}

function priorityChipClass(priority: string): string {
  switch (priority) {
    case 'urgent':
      return 'chip chip-danger';
    case 'high':
      return 'chip chip-warn';
    case 'normal':
      return 'chip';
    case 'low':
    default:
      return 'chip';
  }
}

function webhookChipClass(status: Lead['webhookStatus']): string {
  switch (status) {
    case 'delivered':
      return 'chip chip-success';
    case 'failed_retrying':
      return 'chip chip-warn';
    case 'queued':
      return 'chip chip-accent';
    case 'dead':
      return 'chip chip-danger';
    case 'none':
    default:
      return 'chip';
  }
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function initials(lead: Lead): string {
  const name = lead.name ?? lead.email ?? 'VI';
  return name
    .split(/\s+|@/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'VI';
}

export function LeadsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const [tab, setTab] = useState<TabId>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [manualLeadOpen, setManualLeadOpen] = useState(false);
  const [manualLeadError, setManualLeadError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== '/') return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === 'INPUT' ||
          t.tagName === 'TEXTAREA' ||
          t.isContentEditable)
      )
        return;
      e.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const params: Record<string, string | number> = { page, limit: PAGE_SIZE };
  if (search.trim()) params['search'] = search.trim();
  if (tab !== 'all') params['type'] = tab;

  const { data, isLoading, isError, error, refetch } = useQuery<LeadsResponse>({
    queryKey: ['leads', page, search, tab],
    queryFn: () => api.get('/admin/leads', { params }).then((r) => r.data),
  });

  const retryMutation = useMutation({
    mutationFn: async (leadId: string) =>
      api.post(`/admin/leads/${leadId}/webhook/retry`).then((r) => r.data),
    onMutate: (leadId) => setRetryingId(leadId),
    onSuccess: () => {
      toast.success('Webhook re-queued for delivery');
      queryClient.invalidateQueries({ queryKey: ['leads'] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err?.response?.data?.message ?? 'Failed to retry webhook.');
    },
    onSettled: () => setRetryingId(null),
  });

  const manualLeadMutation = useMutation({
    mutationFn: (payload: ManualLeadPayload) =>
      api.post('/chat/leads', {
        // Only keys CaptureLeadSchema accepts — the rest of the modal
        // fields (organization, source, priority, notes, fireWebhook)
        // have no backend field yet and are tracked by a separate TODO.
        name: payload.name.trim() || undefined,
        email: payload.email.trim() || undefined,
        phone: payload.phone.trim() || undefined,
        interestedProduct: payload.interest.trim() || undefined,
        type: payload.type,
      }).then((r) => r.data),
    onSuccess: () => {
      toast.success('Lead created');
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      setManualLeadOpen(false);
      setManualLeadError(null);
    },
    onError: (err: { response?: { data?: { error?: string; message?: string } }; message?: string }) => {
      const msg =
        err?.response?.data?.error ??
        err?.response?.data?.message ??
        err?.message ??
        'Failed to create lead';
      setManualLeadError(msg);
    },
  });

  const counts = data?.counts ?? {
    total: 0,
    actionable: 0,
    reviewPending: 0,
    deadWebhooks: 0,
    byType: { warm: 0, contact: 0, customer: 0, b2b: 0, rejected: 0 },
  };

  const hotCount = data?.leads.filter((l) => (l.score ?? 0) >= 80).length ?? 0;
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  function handleExportCsv() {
    if (!data?.leads.length) return;
    const rows = data.leads.map((lead) => ({
      name: lead.name ?? '',
      organization: lead.organization ?? '',
      email: lead.email ?? '',
      phone: lead.phone ?? '',
      type: lead.type,
      priority: lead.priority,
      score: lead.score ?? 0,
      source: lead.source,
      interestedProduct: lead.interestedProduct ?? '',
      productInterests: lead.productInterests.join(', '),
      tags: lead.tags.join(', '),
      webhookStatus: lead.webhookStatus,
      webhookRetryCount: lead.webhookRetryCount,
      createdAt: lead.createdAt,
    }));
    exportToCsv(rows, 'leads.csv');
  }

  function handleManualLead() {
    setManualLeadError(null);
    setManualLeadOpen(true);
  }

  return (
    <div className="cf-page">
      <SectionHeader
        kicker="Pipeline"
        title="Leads"
        subtitle={`${formatNumber(counts.total)} total · ${formatNumber(counts.reviewPending)} pending review`}
        actions={
          <>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={handleExportCsv}
              disabled={!data?.leads.length}
            >
              <Download size={14} /> Export CSV
            </button>
            <button type="button" className="btn btn-primary" onClick={handleManualLead}>
              + Manual lead
            </button>
          </>
        }
      />

      <div className="px-8 py-6 space-y-6">
        {/* KPI strip */}
        <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
          <Kpi k="Total" v={formatNumber(counts.total)} s="captured" />
          <Kpi
            k="Actionable"
            v={formatNumber(counts.actionable)}
            s="ready to contact"
            accent
          />
          <Kpi k="Hot (80+)" v={formatNumber(hotCount)} s="≥ 80 score" />
          <Kpi
            k="Review pending"
            v={formatNumber(counts.reviewPending)}
            s="needs triage"
            onClick={() => navigate('/leads/review')}
          />
          <Kpi
            k="Dead webhooks"
            v={formatNumber(counts.deadWebhooks)}
            s="retry exhausted"
            danger
          />
        </section>

        {/* Filter row */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="seg flex h-8 p-0.5 text-[12px]">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setPage(1);
                }}
                className={`${tab === t.id ? 'is-active' : ''} px-3 rounded-[5px]`.trim()}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2 h-9 px-3 rounded-md border border-line bg-bg-elev w-[300px] max-w-full">
            <Search size={14} className="text-fg-subtle" />
            <input
              ref={searchRef}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search leads…"
              className="flex-1 bg-transparent text-[13px] outline-none placeholder:text-fg-subtle text-fg"
            />
            <span className="kbd">/</span>
          </div>
        </div>

        {isError && (
          <div>
            <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
          </div>
        )}

        {/* Table */}
        <div className="cf-card overflow-hidden">
          <table className="w-full text-[13px]">
            <thead className="bg-bg-sunken">
              <tr className="text-[10.5px] mono uppercase tracking-wider text-fg-subtle">
                <th className="text-left font-normal px-5 py-2.5 w-8">
                  <input type="checkbox" aria-label="Select all" />
                </th>
                <th className="text-left font-normal py-2.5">Lead</th>
                <th className="text-left font-normal py-2.5">Interest</th>
                <th className="text-left font-normal py-2.5">Type</th>
                <th className="text-left font-normal py-2.5">Priority</th>
                <th className="text-left font-normal py-2.5 w-[120px]">Score</th>
                <th className="text-left font-normal py-2.5">Webhook</th>
                <th className="text-right font-normal px-5 py-2.5">Captured</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="p-6">
                    <LoadingSkeleton variant="table" />
                  </td>
                </tr>
              ) : !data || data.leads.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-[13px] text-fg-subtle">
                    No leads match this view.
                  </td>
                </tr>
              ) : (
                data.leads.map((lead) => {
                  const interest =
                    lead.productInterests.length > 0
                      ? lead.productInterests.slice(0, 2).join(', ') +
                        (lead.productInterests.length > 2
                          ? ` +${lead.productInterests.length - 2}`
                          : '')
                      : lead.interestedProduct || '—';
                  const score = lead.score ?? 0;
                  const canRetry =
                    canWrite(user?.role) &&
                    (lead.webhookStatus === 'dead' ||
                      lead.webhookStatus === 'failed_retrying');
                  return (
                    <tr
                      key={lead.id}
                      className="hover:bg-bg-sunken cursor-pointer"
                      onClick={() => {
                        if (lead.conversationId) {
                          navigate(`/conversations/${lead.conversationId}`);
                        }
                      }}
                    >
                      <td className="px-5 py-3" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" aria-label={`Select ${lead.name ?? 'lead'}`} />
                      </td>
                      <td className="py-3">
                        <div className="flex items-center gap-2.5">
                          <span className="w-7 h-7 rounded-full bg-bg-sunken border border-line grid place-items-center text-[11px] mono text-fg-muted shrink-0">
                            {initials(lead)}
                          </span>
                          <div className="leading-tight min-w-0">
                            <div className="text-[13px] text-fg truncate">
                              {lead.name ?? <span className="text-fg-subtle">Unnamed</span>}
                            </div>
                            <div className="text-[11.5px] mono text-fg-subtle truncate max-w-[180px]">
                              {lead.email ?? lead.phone ?? '—'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-4 truncate max-w-[200px] text-fg-muted text-[12.5px]">
                        {interest}
                      </td>
                      <td className="py-3">
                        <span className={typeChipClass(lead.type)}>{lead.type}</span>
                      </td>
                      <td className="py-3">
                        <span className={priorityChipClass(lead.priority)}>{lead.priority}</span>
                      </td>
                      <td className="py-3">
                        <div className="flex flex-col gap-1">
                          <span className="mono tnum text-[13px] text-fg">{score}</span>
                          <ProgressBar value={score} height={4} width={40} />
                        </div>
                      </td>
                      <td className="py-3">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={webhookChipClass(lead.webhookStatus)}
                            title={lead.webhookLastError ?? undefined}
                          >
                            {lead.webhookStatus}
                            {lead.webhookRetryCount > 0
                              ? ` (${lead.webhookRetryCount})`
                              : ''}
                          </span>
                          {canRetry && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                retryMutation.mutate(lead.id);
                              }}
                              disabled={retryingId === lead.id}
                              className="p-1 rounded text-fg-subtle hover:text-fg hover:bg-bg-sunken disabled:opacity-50"
                              title="Retry webhook"
                              aria-label="Retry webhook"
                            >
                              <RefreshCw
                                size={12}
                                className={retryingId === lead.id ? 'animate-spin' : ''}
                              />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <span className="mono tnum text-[11.5px] text-fg-subtle">
                            {relativeTime(lead.createdAt)}
                          </span>
                          {lead.conversationId && (
                            <ExternalLink size={12} className="text-fg-subtle" />
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>

          {data && data.leads.length > 0 && (
            <div className="px-5 py-3 border-t border-line flex items-center justify-between text-[11.5px] text-fg-subtle">
              <span>
                Showing{' '}
                <span className="mono tnum text-fg">
                  {(page - 1) * PAGE_SIZE + 1}–{(page - 1) * PAGE_SIZE + data.leads.length}
                </span>{' '}
                of <span className="mono tnum text-fg">{formatNumber(data.total)}</span>
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPage(Math.max(1, page - 1))}
                  disabled={page === 1}
                  className="h-7 w-7 grid place-items-center rounded-md border border-line text-fg-muted hover:text-fg disabled:opacity-40"
                  aria-label="Previous page"
                >
                  ‹
                </button>
                <span className="mono tnum text-[12px] text-fg px-2">
                  {page} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setPage(Math.min(totalPages, page + 1))}
                  disabled={page === totalPages}
                  className="h-7 w-7 grid place-items-center rounded-md border border-line text-fg-muted hover:text-fg disabled:opacity-40"
                  aria-label="Next page"
                >
                  ›
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <ManualLeadModal
        open={manualLeadOpen}
        onClose={() => {
          setManualLeadOpen(false);
          setManualLeadError(null);
          manualLeadMutation.reset();
        }}
        onSubmit={(payload) => manualLeadMutation.mutate(payload)}
        loading={manualLeadMutation.isPending}
        error={manualLeadError}
      />
    </div>
  );
}

interface KpiProps {
  k: string;
  v: string;
  s: string;
  accent?: boolean;
  danger?: boolean;
  onClick?: () => void;
}

function Kpi({ k, v, s, accent, danger, onClick }: KpiProps) {
  const clickable = typeof onClick === 'function';
  const baseClasses = `cf-card p-4 ${accent ? 'relative' : ''} ${
    clickable ? 'cursor-pointer hover:border-line-strong' : ''
  }`;

  return (
    <div
      className={baseClasses}
      onClick={onClick}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
    >
      <div className={`text-[10.5px] mono uppercase tracking-wider ${accent ? 'text-accent-ink' : 'text-fg-subtle'}`}>
        {k}
      </div>
      <div
        className={`mono tnum text-[24px] font-medium mt-1 ${
          danger ? 'text-danger' : accent ? 'text-accent-ink' : 'text-fg'
        }`}
      >
        {v}
      </div>
      <div className="text-[11.5px] text-fg-subtle">{s}</div>
      {accent && (
        <div
          className="absolute inset-y-0 right-0 w-[3px] bg-accent rounded-r-[10px]"
          aria-hidden
        />
      )}
    </div>
  );
}
