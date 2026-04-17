import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit2,
  ExternalLink,
  Filter,
  Flame,
  Gauge,
  HelpCircle,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  Users,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Pagination,
  Select,
  StatTile,
  StatTileGrid,
} from '../components/ui/index.js';
import { formatNumber } from '../lib/format.js';
import { TagPill } from '../lib/lead-tags.js';

interface ReviewLead {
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
  score?: number;
  scoreBreakdown?: Record<string, number | undefined> | null;
  reviewed?: boolean;
  createdAt: string;
}

const TYPE_BADGE: Record<string, string> = {
  warm: 'bg-gray-100 text-gray-700',
  contact: 'bg-blue-100 text-blue-700',
  customer: 'bg-green-100 text-green-700',
  b2b: 'bg-amber-100 text-amber-700',
  rejected: 'bg-red-100 text-red-700',
};

const PRIORITY_BADGE: Record<string, string> = {
  low: 'bg-gray-100 text-gray-600',
  normal: 'bg-gray-100 text-gray-700',
  high: 'bg-yellow-100 text-yellow-700',
  urgent: 'bg-red-100 text-red-700',
};

const PAGE_SIZE = 25;
const TYPE_FILTERS: Array<{ id: 'all' | string; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'warm', label: 'Warm' },
  { id: 'contact', label: 'Contact' },
  { id: 'customer', label: 'Customer' },
  { id: 'b2b', label: 'B2B' },
];

type SortKey = 'newest' | 'oldest' | 'score_desc' | 'score_asc';

function scoreColor(score: number): string {
  if (score >= 60) return 'bg-green-100 text-green-700 ring-green-200';
  if (score >= 40) return 'bg-yellow-100 text-yellow-700 ring-yellow-200';
  return 'bg-gray-100 text-gray-600 ring-gray-200';
}

function formatRelative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.max(0, Math.floor(diff / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function isMultiplier(key: string): boolean {
  return /multiplier|confidence|decay|stale/i.test(key);
}

interface EditState {
  name: string;
  email: string;
  phone: string;
  organization: string;
}

function LeadReviewCard({
  lead,
  onMutate,
  mutatingId,
}: {
  lead: ReviewLead;
  onMutate: (
    leadId: string,
    action: 'approve' | 'edit' | 'reject',
    corrections?: Record<string, string | null>,
  ) => void;
  mutatingId: string | null;
}) {
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [form, setForm] = useState<EditState>({
    name: lead.name ?? '',
    email: lead.email ?? '',
    phone: lead.phone ?? '',
    organization: lead.organization ?? '',
  });

  const isMutating = mutatingId === lead.id;
  const score = lead.score ?? 0;
  const breakdownEntries = Object.entries(lead.scoreBreakdown ?? {}).filter(
    ([, v]) => typeof v === 'number',
  ) as Array<[string, number]>;

  const primaryLabel = lead.name ?? lead.email ?? lead.phone ?? 'Anonymous visitor';
  const secondaryLabel = lead.organization ?? lead.interestedProduct ?? null;

  const isUrgent = lead.priority === 'urgent';

  return (
    <div
      className={`bg-white rounded-xl border hover:border-gray-300 transition-colors shadow-sm overflow-hidden ${
        isUrgent ? 'border-amber-200 border-l-4 border-l-amber-400 bg-amber-50/40' : 'border-gray-200'
      }`}
    >
      {/* Header */}
      <div className="p-5 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              title={`Score ${score}`}
              className={`flex flex-col items-center justify-center w-14 h-14 rounded-lg ring-1 tabular-nums ${scoreColor(score)}`}
            >
              <span className="text-lg font-semibold leading-none">{score}</span>
              <span className="text-[10px] uppercase tracking-wide opacity-75 mt-0.5">score</span>
            </div>
            <div className="min-w-0">
              <h3 className="font-medium text-gray-900 truncate">{primaryLabel}</h3>
              {secondaryLabel ? (
                <p className="text-sm text-gray-500 truncate">{secondaryLabel}</p>
              ) : null}
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                <span
                  className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${TYPE_BADGE[lead.type] ?? 'bg-gray-100 text-gray-700'}`}
                >
                  {lead.type}
                </span>
                <span
                  className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${PRIORITY_BADGE[lead.priority] ?? 'bg-gray-100 text-gray-700'}`}
                >
                  {lead.priority}
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-gray-500">
                  <Clock size={12} />
                  {formatRelative(lead.createdAt)}
                </span>
              </div>
            </div>
          </div>
          {lead.conversationId ? (
            <button
              onClick={() => navigate(`/conversations/${lead.conversationId}`)}
              className="inline-flex items-center gap-1 text-sm text-indigo-600 hover:text-indigo-800 shrink-0"
            >
              <ExternalLink size={14} />
              Conversation
            </button>
          ) : null}
        </div>
      </div>

      {/* Identity */}
      <div className="px-5 py-3 border-t border-gray-100 bg-gray-50/50">
        {editing ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <Input
              label="Email"
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
            <Input
              label="Phone"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
            <Input
              label="Organization"
              value={form.organization}
              onChange={(e) => setForm({ ...form, organization: e.target.value })}
            />
          </div>
        ) : (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-y-2 gap-x-6 text-sm">
            <Field label="Name" value={lead.name} />
            <Field label="Email" value={lead.email} mono />
            <Field label="Phone" value={lead.phone} mono />
            <Field label="Organization" value={lead.organization} />
          </dl>
        )}
      </div>

      {/* Signals (products + tags) */}
      {(lead.productInterests.length > 0 || lead.tags.length > 0) && (
        <div className="px-5 py-3 border-t border-gray-100 flex flex-wrap gap-1.5">
          {lead.productInterests.map((p) => (
            <span
              key={`p-${p}`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-xs font-medium"
            >
              <Sparkles size={10} />
              {p}
            </span>
          ))}
          {lead.tags.map((t) => (
            <TagPill key={`t-${t}`} tag={t} size="sm" />
          ))}
        </div>
      )}

      {/* Score breakdown (collapsible) */}
      {breakdownEntries.length > 0 && (
        <div className="border-t border-gray-100">
          <button
            onClick={() => setBreakdownOpen((v) => !v)}
            className="w-full flex items-center justify-between px-5 py-2.5 text-xs font-medium text-gray-600 hover:bg-gray-50"
          >
            <span className="inline-flex items-center gap-1.5">
              <TrendingDown size={12} />
              Score breakdown ({breakdownEntries.length})
            </span>
            {breakdownOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {breakdownOpen && (
            <div className="px-5 pb-3 flex flex-wrap gap-1.5">
              {breakdownEntries.map(([key, value]) => {
                const mult = isMultiplier(key);
                const positive = mult ? value >= 1 : value > 0;
                const cls = mult
                  ? 'bg-purple-50 text-purple-700 border-purple-200'
                  : positive
                  ? 'bg-green-50 text-green-700 border-green-200'
                  : 'bg-red-50 text-red-700 border-red-200';
                const display = mult ? `×${value}` : value > 0 ? `+${value}` : `${value}`;
                return (
                  <span
                    key={key}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] tabular-nums ${cls}`}
                  >
                    <span className="font-medium">{display}</span>
                    <span className="opacity-75">{key}</span>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-t border-gray-100 bg-gray-50/50">
        {editing ? (
          <>
            <Button
              variant="primary"
              size="sm"
              loading={isMutating}
              onClick={() => {
                onMutate(lead.id, 'edit', {
                  name: form.name || null,
                  email: form.email || null,
                  phone: form.phone || null,
                  organization: form.organization || null,
                });
                setEditing(false);
              }}
            >
              Save &amp; Approve
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="primary"
              size="sm"
              icon={<CheckCircle size={14} />}
              loading={isMutating}
              onClick={() => onMutate(lead.id, 'approve')}
            >
              Approve
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<Edit2 size={14} />}
              onClick={() => setEditing(true)}
            >
              Edit
            </Button>
            <Button
              variant="danger"
              size="sm"
              icon={<XCircle size={14} />}
              onClick={() => setRejectOpen(true)}
            >
              Reject
            </Button>
          </>
        )}
      </div>

      <ConfirmModal
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        onConfirm={() => {
          setRejectOpen(false);
          onMutate(lead.id, 'reject');
        }}
        title="Reject lead?"
        description="This lead will be marked as rejected and removed from the review queue. This is a soft-delete convention."
        variant="danger"
        confirmLabel="Reject lead"
        loading={isMutating}
      />
    </div>
  );
}

function Field({ label, value, mono }: { label: string; value?: string | null; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd
        className={`text-gray-900 truncate ${mono ? 'font-mono text-[13px]' : ''} ${
          !value ? 'text-gray-400' : ''
        }`}
      >
        {value ?? '—'}
      </dd>
    </div>
  );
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

export function LeadReviewPage() {
  const queryClient = useQueryClient();
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [sortKey, setSortKey] = useState<SortKey>('newest');
  const [page, setPage] = useState(1);
  const [showHelp, setShowHelp] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery<{
    leads: ReviewLead[];
    total: number;
  }>({
    queryKey: ['leads', 'review'],
    queryFn: () =>
      api.get('/admin/leads/review', { params: { limit: 200, offset: 0 } }).then((r) => r.data),
  });

  const reviewMutation = useMutation({
    mutationFn: async (params: {
      leadId: string;
      action: 'approve' | 'edit' | 'reject';
      corrections?: Record<string, string | null>;
    }) => {
      const body: Record<string, unknown> = { action: params.action };
      if (params.corrections) body['corrections'] = params.corrections;
      const res = await api.patch(`/admin/leads/${params.leadId}/review`, body);
      return res.data;
    },
    onMutate: ({ leadId }) => setMutatingId(leadId),
    onSettled: () => {
      setMutatingId(null);
      queryClient.invalidateQueries({ queryKey: ['leads'] });
    },
  });

  const leads = data?.leads ?? [];

  const stats = useMemo(() => {
    if (leads.length === 0) {
      return { total: 0, urgent: 0, avgScore: 0, oldestAgeMs: 0 };
    }
    const urgent = leads.filter((l) => l.priority === 'urgent' || l.priority === 'high').length;
    const sum = leads.reduce((acc, l) => acc + (l.score ?? 0), 0);
    const oldest = leads.reduce(
      (acc, l) => Math.max(acc, Date.now() - new Date(l.createdAt).getTime()),
      0,
    );
    return {
      total: leads.length,
      urgent,
      avgScore: Math.round(sum / leads.length),
      oldestAgeMs: oldest,
    };
  }, [leads]);

  const filtered = useMemo(() => {
    const base = typeFilter === 'all' ? leads : leads.filter((l) => l.type === typeFilter);
    const sorted = [...base].sort((a, b) => {
      switch (sortKey) {
        case 'newest':
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        case 'oldest':
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        case 'score_desc':
          return (b.score ?? 0) - (a.score ?? 0);
        case 'score_asc':
          return (a.score ?? 0) - (b.score ?? 0);
      }
    });
    return sorted;
  }, [leads, typeFilter, sortKey]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageLeads = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const typeCounts = useMemo(() => {
    const counts: Record<string, number> = { all: leads.length };
    for (const l of leads) counts[l.type] = (counts[l.type] ?? 0) + 1;
    return counts;
  }, [leads]);

  const oldestAgeLabel = (() => {
    if (stats.oldestAgeMs === 0) return '—';
    const h = Math.floor(stats.oldestAgeMs / (1000 * 60 * 60));
    if (h < 1) return `${Math.floor(stats.oldestAgeMs / (1000 * 60))}m`;
    if (h < 24) return `${h}h`;
    return `${Math.floor(h / 24)}d`;
  })();

  const helpAddon = (
    <button
      type="button"
      onClick={() => setShowHelp(true)}
      className="inline-flex items-center justify-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
      aria-label="About the review queue"
    >
      <HelpCircle size={18} />
    </button>
  );

  if (isLoading) {
    return (
      <div>
        <PageHeader
          title="Lead Review"
          subtitle="Triage low-confidence captures before they go out"
          titleAddon={helpAddon}
        />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <LoadingSkeleton key={i} variant="card" />
          ))}
        </div>
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <LoadingSkeleton key={i} variant="card" />
          ))}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div>
        <PageHeader title="Lead Review" titleAddon={helpAddon} />
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }

  const subtitle =
    leads.length === 0
      ? 'No leads awaiting review'
      : `${leads.length} lead${leads.length === 1 ? '' : 's'} awaiting review`;

  return (
    <div>
      <PageHeader title="Lead Review" subtitle={subtitle} titleAddon={helpAddon} />

      {leads.length > 0 && (
        <StatTileGrid count={4}>
          <StatTile
            icon={<Users size={18} className="text-gray-600" />}
            iconBg="bg-gray-100"
            label="Queued"
            value={formatNumber(stats.total)}
          />
          <StatTile
            icon={<Flame size={18} className="text-red-600" />}
            iconBg="bg-red-100"
            label="High / Urgent"
            value={formatNumber(stats.urgent)}
            emphasis={stats.urgent > 0 ? 'red' : undefined}
          />
          <StatTile
            icon={<Gauge size={18} className="text-indigo-600" />}
            iconBg="bg-indigo-100"
            label="Avg score"
            value={stats.avgScore}
            emphasis={
              stats.avgScore >= 60 ? 'green' : stats.avgScore >= 40 ? 'amber' : undefined
            }
          />
          <StatTile
            icon={<Clock size={18} className="text-amber-600" />}
            iconBg="bg-amber-100"
            label="Oldest"
            value={oldestAgeLabel}
            sub="since capture"
          />
        </StatTileGrid>
      )}

      <Card className="!p-0 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-4">
          <CardHeader
            icon={<ShieldAlert size={18} className="text-amber-600" />}
            iconBg="bg-amber-100"
            title="Review queue"
            subtitle={
              leads.length === 0
                ? 'Nothing queued — low-confidence captures will appear here.'
                : `${filtered.length} shown · ${leads.length} queued`
            }
          />
        </div>

        {leads.length > 0 && (
          <div className="px-5 py-3 border-b border-gray-100 flex flex-wrap items-center gap-3 bg-gray-50/60">
            <div className="inline-flex items-center gap-1.5 text-sm text-gray-500 mr-1">
              <Filter size={14} />
              Filter
            </div>
            <div className="flex flex-wrap gap-1.5">
              {TYPE_FILTERS.map((f) => {
                const active = typeFilter === f.id;
                const count = typeCounts[f.id] ?? 0;
                return (
                  <button
                    key={f.id}
                    onClick={() => {
                      setTypeFilter(f.id);
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {f.label}
                    <span
                      className={`tabular-nums ${active ? 'text-white/80' : 'text-gray-500'}`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <label className="text-sm text-gray-500">Sort</label>
              <Select
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
                className="!w-auto"
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="score_desc">Highest score</option>
                <option value="score_asc">Lowest score</option>
              </Select>
            </div>
          </div>
        )}

        <div className="p-5">
          {filtered.length === 0 ? (
            <EmptyState
              icon={ShieldAlert}
              title={leads.length === 0 ? 'No leads to review' : 'No leads match this filter'}
              description={
                leads.length === 0
                  ? 'Low-confidence or ambiguous captures appear here. Everything is clean for now.'
                  : 'Try clearing the filter or switching to a different type.'
              }
            />
          ) : (
            <>
              <div className="space-y-3">
                {pageLeads.map((lead) => (
                  <LeadReviewCard
                    key={lead.id}
                    lead={lead}
                    mutatingId={mutatingId}
                    onMutate={(leadId, action, corrections) =>
                      reviewMutation.mutate({
                        leadId,
                        action,
                        ...(corrections ? { corrections } : {}),
                      })
                    }
                  />
                ))}
              </div>
              {totalPages > 1 && (
                <div className="mt-6">
                  <Pagination
                    page={currentPage}
                    totalPages={totalPages}
                    onPageChange={setPage}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </Card>

      <Modal
        open={showHelp}
        onClose={() => setShowHelp(false)}
        size="lg"
        title="About the review queue"
      >
        <p className="text-sm text-gray-500 mb-4">
          How low-confidence captures get triaged before they ship.
        </p>
        <dl className="space-y-4 text-sm">
            <div>
              <dt className="font-medium text-gray-900">What lands here</dt>
              <dd className="text-gray-600 mt-0.5">
                Leads with <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">reviewed=false</code>{' '}
                AND <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">score&lt;40</code>{' '}
                — low-confidence extractions where a human should confirm, correct, or reject
                before the lead is counted.
              </dd>
            </div>

            <div>
              <dt className="font-medium text-gray-900">Actions</dt>
              <dd className="text-gray-600 mt-0.5 space-y-1">
                <p>
                  <strong className="text-gray-800">Approve</strong> — marks{' '}
                  <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">reviewed=true</code>{' '}
                  as-is. Use when the captured identity fields look correct.
                </p>
                <p>
                  <strong className="text-gray-800">Edit</strong> — correct name / email / phone
                  / organization inline, then save &amp; approve. The correction is recorded in
                  the audit log.
                </p>
                <p>
                  <strong className="text-gray-800">Reject</strong> — marks the lead as{' '}
                  <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">type=rejected</code>
                  . Soft-delete convention; the lead stays in the DB for audit.
                </p>
              </dd>
            </div>

            <div>
              <dt className="font-medium text-gray-900 mb-2">Tags glossary</dt>
              <dd className="text-gray-600 space-y-2">
                <div className="flex items-center gap-3">
                  <TagPill tag="bulk_inquiry" />
                  <span>asked about wholesale / multi-unit pricing.</span>
                </div>
                <div className="flex items-center gap-3">
                  <TagPill tag="exit_intent" />
                  <span>was about to leave when they shared contact info.</span>
                </div>
                <div className="flex items-center gap-3">
                  <TagPill tag="handoff_requested" />
                  <span>explicitly asked to talk to a human.</span>
                </div>
                <div className="flex items-center gap-3">
                  <TagPill tag="out_of_stock" />
                  <span>inquired about a product that's currently OOS.</span>
                </div>
              </dd>
            </div>

            <div>
              <dt className="font-medium text-gray-900">Score breakdown glyphs</dt>
              <dd className="text-gray-600 mt-0.5">
                <ul className="list-disc ml-5 space-y-0.5">
                  <li>
                    <span className="inline-block px-1.5 py-0.5 rounded border bg-green-50 text-green-700 border-green-200 text-[11px]">
                      +N
                    </span>{' '}
                    — positive signal that added to the score.
                  </li>
                  <li>
                    <span className="inline-block px-1.5 py-0.5 rounded border bg-red-50 text-red-700 border-red-200 text-[11px]">
                      0
                    </span>{' '}
                    — missing signal (no contribution).
                  </li>
                  <li>
                    <span className="inline-block px-1.5 py-0.5 rounded border bg-purple-50 text-purple-700 border-purple-200 text-[11px]">
                      ×0.7
                    </span>{' '}
                    — multiplier (low LLM confidence or stale lead).
                  </li>
                </ul>
              </dd>
            </div>
        </dl>
      </Modal>
    </div>
  );
}
