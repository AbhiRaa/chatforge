import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
} from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { TagPill } from '../lib/lead-tags.js';
import {
  ExportLeadsModal,
  type ExportLeadsPayload,
} from '../components/modals/ExportLeadsModal.js';
import {
  LoadingSkeleton,
  ProgressBar,
  SectionHeader,
  useToast,
} from '../components/ui/index.js';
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
type PriorityFilter = 'any' | 'low' | 'normal' | 'high' | 'urgent';
type WebhookFilter = 'any' | 'none' | 'queued' | 'delivered' | 'failed_retrying' | 'dead';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'warm', label: 'Warm' },
  { id: 'contact', label: 'Contact' },
  { id: 'customer', label: 'Customer' },
  { id: 'b2b', label: 'B2B' },
  { id: 'rejected', label: 'Rejected' },
];

const PRIORITY_CHIPS: Array<{ id: Exclude<PriorityFilter, 'any'>; label: string }> = [
  { id: 'low', label: 'Low' },
  { id: 'normal', label: 'Normal' },
  { id: 'high', label: 'High' },
  { id: 'urgent', label: 'Urgent' },
];

const WEBHOOK_CHIPS: Array<{ id: Exclude<WebhookFilter, 'any'>; label: string }> = [
  { id: 'delivered', label: 'Delivered' },
  { id: 'failed_retrying', label: 'Retrying' },
  { id: 'dead', label: 'Dead' },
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
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<TabId>('all');
  // Seed from ?search= so deep-links from Overview (Top Questions) and
  // other pages pre-fill the filter.
  const [search, setSearch] = useState(() => searchParams.get('search') ?? '');
  const [page, setPage] = useState(1);
  // In-header filter chips. Each dimension is mutex per group (priority,
  // webhook); actionable + unreviewed are independent boolean toggles.
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('any');
  const [webhookFilter, setWebhookFilter] = useState<WebhookFilter>('any');
  // Hidden score-threshold filter driven by the Actionable / Hot KPI tiles.
  // No chip in the filter row — surfaced via a small dismissible pill above
  // the table when active. null = no minScore filter applied.
  const [minScoreFilter, setMinScoreFilter] = useState<number | null>(null);
  // Sortable columns. Default = most-recent captured first. Clicking a
  // column header flips between desc / asc; no "unset" state — always have
  // a sort active so the list is deterministic.
  const [sortBy, setSortBy] = useState<'name' | 'score' | 'createdAt'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [retryingId, setRetryingId] = useState<string | null>(null);
  // Bulk-selection state. Persists across pages by id; select-all toggles only
  // the current page's rows — same pattern as ConversationsPage (TODO-246).
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [exportOpen, setExportOpen] = useState(false);
  const [exportLoading, setExportLoading] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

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

  const params: Record<string, string | number | boolean> = { page, limit: PAGE_SIZE };
  if (search.trim()) params['search'] = search.trim();
  if (tab !== 'all') params['type'] = tab;
  if (priorityFilter !== 'any') params['priority'] = priorityFilter;
  if (webhookFilter !== 'any') params['webhookStatus'] = webhookFilter;
  if (minScoreFilter != null) params['minScore'] = minScoreFilter;
  params['sortBy'] = sortBy;
  params['sortOrder'] = sortOrder;

  const { data, isLoading, isError, error, refetch } = useQuery<LeadsResponse>({
    queryKey: [
      'leads',
      page,
      search,
      tab,
      priorityFilter,
      webhookFilter,
      minScoreFilter,
      sortBy,
      sortOrder,
    ],
    queryFn: () => api.get('/admin/leads', { params }).then((r) => r.data),
  });

  // Column header click: if same column, flip asc/desc; if different column,
  // set it to desc. No "unset" state — list is always deterministically sorted.
  const toggleSort = (col: 'name' | 'score' | 'createdAt') => {
    if (sortBy === col) {
      setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setSortOrder('desc');
    }
    setPage(1);
  };

  // Click-to-toggle — clicking the current selection deselects it.
  const togglePriority = (next: Exclude<PriorityFilter, 'any'>) => {
    setPriorityFilter((prev) => (prev === next ? 'any' : next));
    setPage(1);
  };
  const toggleWebhook = (next: Exclude<WebhookFilter, 'any'>) => {
    setWebhookFilter((prev) => (prev === next ? 'any' : next));
    setPage(1);
  };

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

  const counts = data?.counts ?? {
    total: 0,
    actionable: 0,
    reviewPending: 0,
    deadWebhooks: 0,
    byType: { warm: 0, contact: 0, customer: 0, b2b: 0, rejected: 0 },
  };

  const hotCount = data?.leads.filter((l) => (l.score ?? 0) >= 70).length ?? 0;
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  // Tri-state select-all for the current page.
  const currentPageIds = data?.leads.map((l) => l.id) ?? [];
  const pageSelectedCount = currentPageIds.filter((id) => selectedIds.has(id)).length;
  const allPageSelected = currentPageIds.length > 0 && pageSelectedCount === currentPageIds.length;
  const somePageSelected = pageSelectedCount > 0 && !allPageSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = somePageSelected;
    }
  }, [somePageSelected]);

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllCurrentPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const id of currentPageIds) next.delete(id);
      } else {
        for (const id of currentPageIds) next.add(id);
      }
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  const handleExport = async (payload: ExportLeadsPayload) => {
    setExportLoading(true);
    try {
      const hasSelection = selectedIds.size > 0;
      const body = {
        format: payload.format,
        range: payload.range,
        ...(payload.customFrom ? { customFrom: payload.customFrom } : {}),
        ...(payload.customTo ? { customTo: payload.customTo } : {}),
        include: payload.include,
        ...(hasSelection
          ? { ids: Array.from(selectedIds) }
          : {
              filters: {
                ...(search.trim() ? { search: search.trim() } : {}),
                ...(tab !== 'all' ? { type: tab } : {}),
              },
            }),
      };

      const response = await api.post('/admin/leads/export', body, {
        responseType: 'blob',
      });

      const contentDisposition = response.headers['content-disposition'] as string | undefined;
      const match = contentDisposition?.match(/filename="([^"]+)"/);
      const filename =
        match?.[1] ?? `leads-${new Date().toISOString().split('T')[0]}.${payload.format}`;

      const url = URL.createObjectURL(response.data as Blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      const rowCount = response.headers['x-row-count'];
      toast.success(
        `Exported ${rowCount ?? '?'} lead${rowCount === '1' ? '' : 's'} as ${payload.format.toUpperCase()}.`,
      );
      setExportOpen(false);
    } catch (err) {
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        'Export failed. Please try again.';
      toast.error(message);
    } finally {
      setExportLoading(false);
    }
  };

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
              className="btn btn-primary"
              onClick={() => setExportOpen(true)}
              disabled={!data?.leads.length && selectedIds.size === 0}
            >
              <Download size={14} />
              {selectedIds.size > 0 ? 'Export selected' : 'Export CSV'}
            </button>
          </>
        }
      />

      <div className="px-8 py-6 space-y-6">
        {/* KPI strip — each tile clickable to jump to the matching filter
            preset. "Review pending" stays a page navigation (/leads/review
            is a dedicated workflow). Others set the in-page filter state. */}
        <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
          <Kpi
            k="Total"
            v={formatNumber(counts.total)}
            s="captured"
            onClick={() => {
              // Reset everything back to defaults: no filters, newest-first sort.
              setTab('all');
              setPriorityFilter('any');
              setWebhookFilter('any');
              setMinScoreFilter(null);
              setSortBy('createdAt');
              setSortOrder('desc');
              setSearch('');
              setPage(1);
            }}
          />
          <Kpi
            k="Actionable"
            v={formatNumber(counts.actionable)}
            s="ready to contact"
            accent
            onClick={() => {
              // Filter to score ≥ 50 (the "actionable"/high threshold the
              // count shows). Surfaced via a dismissible pill above the table
              // so operators see the active filter.
              setMinScoreFilter(50);
              setPage(1);
            }}
          />
          <Kpi
            k="Hot (70+)"
            v={formatNumber(hotCount)}
            s="≥ 70 score"
            onClick={() => {
              // Filter to score ≥ 70 (urgent) and sort by score desc so the
              // hottest leads surface first.
              setMinScoreFilter(70);
              setSortBy('score');
              setSortOrder('desc');
              setPage(1);
            }}
          />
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
            onClick={() => {
              setWebhookFilter('dead');
              setPage(1);
            }}
          />
        </section>

        {/* Filter row. Type tabs (mutex), then in-header chip groups for the
            common triage dimensions: Priority (mutex), single toggles for
            Actionable (score ≥50) and Unreviewed (reviewed=false), and the
            Webhook-status chips. Popover was dropped in favor of flat chips
            per TODO-247's discipline. */}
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

          <div className="seg flex h-8 p-0.5 text-[12px]">
            {PRIORITY_CHIPS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => togglePriority(c.id)}
                className={`${priorityFilter === c.id ? 'is-active' : ''} px-3 rounded-[5px]`.trim()}
                aria-pressed={priorityFilter === c.id}
              >
                {c.label}
              </button>
            ))}
          </div>

          {/* Webhook chips sit flush against Priority on the left; only the
              search input is pushed to the right edge via `ml-auto`.
              Actionable + Unreviewed toggles removed per user — the same
              leads are reachable via the Actionable/Hot KPI tiles which
              set a minScore filter. */}
          <div className="seg flex h-8 p-0.5 text-[12px]">
            {WEBHOOK_CHIPS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => toggleWebhook(c.id)}
                className={`${webhookFilter === c.id ? 'is-active' : ''} px-3 rounded-[5px]`.trim()}
                aria-pressed={webhookFilter === c.id}
              >
                {c.label}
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

        {minScoreFilter != null && (
          <div className="flex items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 text-[12px] text-accent-ink bg-accent-weak border border-transparent rounded-full px-2.5 py-1"
              aria-label="Active score filter"
            >
              {minScoreFilter >= 70 ? 'Hot' : 'Actionable'} · ≥{minScoreFilter}
              <button
                type="button"
                onClick={() => {
                  setMinScoreFilter(null);
                  setPage(1);
                }}
                className="text-accent-ink hover:text-fg"
                aria-label="Clear score filter"
              >
                ×
              </button>
            </span>
          </div>
        )}

        {selectedIds.size > 0 && (
          <div className="flex items-center gap-3 px-4 h-10 rounded-md border border-line bg-bg-elev">
            <span className="text-[13px] text-fg">
              <span className="mono tnum">{selectedIds.size}</span> selected
            </span>
            <div className="flex-1" />
            <button
              type="button"
              className="text-[11.5px] text-fg-muted hover:text-fg underline underline-offset-2 decoration-line hover:decoration-fg"
              onClick={clearSelection}
            >
              Clear
            </button>
          </div>
        )}

        {/* Table */}
        <div className="cf-card overflow-hidden">
          <table className="w-full text-[13px]">
            <thead className="bg-bg-sunken">
              <tr className="text-[10.5px] mono uppercase tracking-wider text-fg-subtle">
                <th className="text-left font-normal px-5 py-2.5 w-8">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    aria-label="Select all leads on this page"
                    checked={allPageSelected}
                    onChange={toggleAllCurrentPage}
                    disabled={currentPageIds.length === 0}
                  />
                </th>
                <th className="text-left font-normal py-2.5">
                  <SortHeader
                    label="Lead"
                    col="name"
                    activeCol={sortBy}
                    order={sortOrder}
                    onToggle={toggleSort}
                  />
                </th>
                <th className="text-left font-normal py-2.5">Interests</th>
                <th className="text-left font-normal py-2.5 w-[120px]">Type</th>
                <th className="text-left font-normal py-2.5 w-[120px]">Priority</th>
                <th className="text-left font-normal py-2.5 w-[120px]">
                  <SortHeader
                    label="Score"
                    col="score"
                    activeCol={sortBy}
                    order={sortOrder}
                    onToggle={toggleSort}
                  />
                </th>
                <th className="text-left font-normal py-2.5 w-[140px]">Webhook</th>
                <th className="text-right font-normal px-5 py-2.5">
                  <SortHeader
                    label="Captured"
                    col="createdAt"
                    activeCol={sortBy}
                    order={sortOrder}
                    onToggle={toggleSort}
                    align="right"
                  />
                </th>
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
                  const interestChips = lead.productInterests.length > 0
                    ? lead.productInterests
                    : lead.interestedProduct
                      ? [lead.interestedProduct]
                      : [];
                  const visibleInterests = interestChips.slice(0, 3);
                  const hiddenInterestCount = interestChips.length - visibleInterests.length;
                  const visibleTags = lead.tags.slice(0, 3);
                  const hiddenTagCount = lead.tags.length - visibleTags.length;
                  const hasAnyChip = visibleInterests.length > 0 || visibleTags.length > 0;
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
                        <input
                          type="checkbox"
                          aria-label={`Select lead ${lead.name ?? lead.email ?? lead.id}`}
                          checked={selectedIds.has(lead.id)}
                          onChange={() => toggleOne(lead.id)}
                        />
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
                      <td className="py-3 pr-4 align-top max-w-[260px]">
                        {hasAnyChip ? (
                          <div className="flex flex-wrap gap-1">
                            {visibleInterests.map((p) => (
                              <span
                                key={`interest-${p}`}
                                className="chip chip-accent"
                                title={p}
                              >
                                {p}
                              </span>
                            ))}
                            {hiddenInterestCount > 0 && (
                              <span
                                className="chip"
                                title={interestChips.slice(visibleInterests.length).join(', ')}
                              >
                                +{hiddenInterestCount}
                              </span>
                            )}
                            {visibleTags.map((tag) => (
                              <TagPill key={`tag-${tag}`} tag={tag} size="xs" />
                            ))}
                            {hiddenTagCount > 0 && (
                              <span
                                className="chip"
                                title={lead.tags.slice(visibleTags.length).join(', ')}
                              >
                                +{hiddenTagCount}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-fg-subtle text-[12.5px]">—</span>
                        )}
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

      <ExportLeadsModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        estimatedCount={selectedIds.size > 0 ? selectedIds.size : data?.total ?? 0}
        selectionCount={selectedIds.size}
        loading={exportLoading}
        onSubmit={handleExport}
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

type SortCol = 'name' | 'score' | 'createdAt';

interface SortHeaderProps {
  label: string;
  col: SortCol;
  activeCol: SortCol | null;
  order: 'asc' | 'desc';
  onToggle: (col: SortCol) => void;
  align?: 'left' | 'right';
}

function SortHeader({ label, col, activeCol, order, onToggle, align = 'left' }: SortHeaderProps) {
  const active = activeCol === col;
  const Icon = active ? (order === 'desc' ? ArrowDown : ArrowUp) : ArrowUpDown;
  return (
    <button
      type="button"
      onClick={() => onToggle(col)}
      className={`inline-flex items-center gap-1 ${
        align === 'right' ? 'justify-end w-full' : ''
      } ${active ? 'text-fg' : 'text-fg-subtle hover:text-fg'}`}
      aria-sort={active ? (order === 'desc' ? 'descending' : 'ascending') : 'none'}
    >
      <span className="uppercase tracking-wider">{label}</span>
      <Icon size={11} className={active ? 'opacity-100' : 'opacity-50'} />
    </button>
  );
}
