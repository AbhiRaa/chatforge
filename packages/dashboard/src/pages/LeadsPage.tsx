import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Filter,
  Flame,
  HelpCircle,
  RefreshCw,
  ShieldAlert,
  Target,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { exportToCsv } from '../lib/export.js';
import {
  Button,
  Card,
  EmptyState,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  StatTile,
  StatTileGrid,
  Table,
  useToast,
} from '../components/ui/index.js';
import { formatNumber } from '../lib/format.js';
import { TagPill } from '../lib/lead-tags.js';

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

const WEBHOOK_STATUS_BADGE: Record<Lead['webhookStatus'], string> = {
  none: 'bg-gray-100 text-gray-600',
  queued: 'bg-blue-100 text-blue-700',
  delivered: 'bg-green-100 text-green-700',
  failed_retrying: 'bg-yellow-100 text-yellow-700',
  dead: 'bg-red-100 text-red-700',
};

const TYPE_BADGE_COLORS: Record<string, string> = {
  warm: 'bg-gray-100 text-gray-700',
  contact: 'bg-blue-100 text-blue-700',
  customer: 'bg-green-100 text-green-700',
  b2b: 'bg-amber-100 text-amber-700',
  rejected: 'bg-red-100 text-red-700',
};

const PRIORITY_BADGE_COLORS: Record<string, string> = {
  low: 'bg-gray-100 text-gray-500',
  normal: 'bg-gray-100 text-gray-700',
  high: 'bg-yellow-100 text-yellow-700',
  urgent: 'bg-red-100 text-red-700',
};

const PAGE_SIZE = 20;

function formatRelativeTime(dateStr: string): string {
  const d = new Date(dateStr);
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  if (diff < 604800000) return `${Math.floor(diff / 86400000)}d ago`;
  return d.toLocaleDateString();
}

function scoreBadgeColor(score: number): string {
  if (score >= 60) return 'bg-green-100 text-green-700';
  if (score >= 40) return 'bg-yellow-100 text-yellow-700';
  return 'bg-gray-100 text-gray-600';
}

function renderBreakdown(breakdown: Lead['scoreBreakdown']): string {
  if (!breakdown) return '';
  return Object.entries(breakdown)
    .filter(([, v]) => typeof v === 'number')
    .map(([k, v]) => `${k}: ${v}`)
    .join(' | ');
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
      <div
        className={`w-10 h-10 rounded-lg ${iconBg} flex items-center justify-center shrink-0`}
      >
        {icon}
      </div>
      <div className="min-w-0">
        <h3 className="font-medium text-gray-900">{title}</h3>
        <p className="text-sm text-gray-500">{subtitle}</p>
      </div>
    </div>
  );
}

export function LeadsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showHelp, setShowHelp] = useState(false);
  const [search, setSearch] = useState('');
  const [type, setType] = useState<string>('');
  const [priority, setPriority] = useState<string>('');
  const [webhookStatus, setWebhookStatus] = useState<string>('');
  const [reviewed, setReviewed] = useState<string>(''); // '', 'true', 'false'
  const [actionableOnly, setActionableOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const params: Record<string, string | number> = {
    page,
    limit: PAGE_SIZE,
  };
  if (search.trim()) params['search'] = search.trim();
  if (type) params['type'] = type;
  if (priority) params['priority'] = priority;
  if (webhookStatus) params['webhookStatus'] = webhookStatus;
  if (reviewed) params['reviewed'] = reviewed;
  if (actionableOnly) params['minScore'] = 60;

  const { data, isLoading, isError, error, refetch } = useQuery<LeadsResponse>({
    queryKey: [
      'leads',
      page,
      search,
      type,
      priority,
      webhookStatus,
      reviewed,
      actionableOnly,
    ],
    queryFn: () => api.get('/admin/leads', { params }).then((r) => r.data),
  });

  const retryMutation = useMutation({
    mutationFn: async (leadId: string) => {
      const res = await api.post(`/admin/leads/${leadId}/webhook/retry`);
      return res.data;
    },
    onMutate: (leadId) => setRetryingId(leadId),
    onSuccess: () => {
      toast.success('Webhook re-queued for delivery');
      queryClient.invalidateQueries({ queryKey: ['leads'] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      const message =
        err?.response?.data?.message ?? 'Failed to retry webhook. Please check the URL and try again.';
      toast.error(message);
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

  const hasFilters =
    search.trim() !== '' ||
    type !== '' ||
    priority !== '' ||
    webhookStatus !== '' ||
    reviewed !== '' ||
    actionableOnly;

  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  function clearFilters() {
    setSearch('');
    setType('');
    setPriority('');
    setWebhookStatus('');
    setReviewed('');
    setActionableOnly(false);
    setPage(1);
  }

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

  const helpIcon = (
    <button
      type="button"
      onClick={() => setShowHelp(true)}
      className="text-gray-400 hover:text-gray-600 transition-colors"
      aria-label="About leads, scoring, and webhook flow"
    >
      <HelpCircle size={18} />
    </button>
  );

  const subtitle = hasFilters
    ? `${formatNumber(data?.total ?? 0)} matching`
    : `${formatNumber(counts.total)} captured`;

  return (
    <div>
      <PageHeader
        title="Leads"
        subtitle={subtitle}
        titleAddon={helpIcon}
        actions={
          <Button
            variant="secondary"
            icon={<Download size={16} />}
            onClick={handleExportCsv}
            disabled={!data?.leads.length}
          >
            Export CSV
          </Button>
        }
      />

      <StatTileGrid count={5}>
        <StatTile
          icon={<Users size={18} className="text-gray-600" />}
          iconBg="bg-gray-100"
          label="Total"
          value={formatNumber(counts.total)}
        />
        <StatTile
          icon={<Target size={18} className="text-green-600" />}
          iconBg="bg-green-100"
          label="Actionable"
          value={formatNumber(counts.actionable)}
        />
        <StatTile
          icon={<ShieldAlert size={18} className="text-amber-600" />}
          iconBg="bg-amber-100"
          label="Review pending"
          value={formatNumber(counts.reviewPending)}
          emphasis="amber"
          onClick={() => navigate('/leads/review')}
        />
        <StatTile
          icon={<AlertTriangle size={18} className="text-red-600" />}
          iconBg="bg-red-100"
          label="Dead webhooks"
          value={formatNumber(counts.deadWebhooks)}
          emphasis="red"
        />
        <StatTile
          icon={<Flame size={18} className="text-indigo-600" />}
          iconBg="bg-indigo-100"
          label="B2B"
          value={formatNumber(counts.byType.b2b)}
        />
      </StatTileGrid>

      <Card className="mb-4">
        <div className="flex items-center gap-2 flex-wrap">
          <Filter size={16} className="text-gray-400" />
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search email, name, organization, phone…"
            className="flex-1 min-w-[16rem]"
          />
          <Select
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setPage(1);
            }}
            className="w-28"
            aria-label="Filter by type"
          >
            <option value="">Type</option>
            <option value="warm">Warm</option>
            <option value="contact">Contact</option>
            <option value="customer">Customer</option>
            <option value="b2b">B2B</option>
            <option value="rejected">Rejected</option>
          </Select>
          <Select
            value={priority}
            onChange={(e) => {
              setPriority(e.target.value);
              setPage(1);
            }}
            className="w-28"
            aria-label="Filter by priority"
          >
            <option value="">Priority</option>
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </Select>
          <Select
            value={webhookStatus}
            onChange={(e) => {
              setWebhookStatus(e.target.value);
              setPage(1);
            }}
            className="w-32"
            aria-label="Filter by webhook state"
          >
            <option value="">Webhook</option>
            <option value="delivered">Delivered</option>
            <option value="queued">Queued</option>
            <option value="failed_retrying">Retrying</option>
            <option value="dead">Dead</option>
            <option value="none">None</option>
          </Select>
          <Select
            value={reviewed}
            onChange={(e) => {
              setReviewed(e.target.value);
              setPage(1);
            }}
            className="w-32"
            aria-label="Filter by review status"
          >
            <option value="">Reviewed?</option>
            <option value="true">Reviewed</option>
            <option value="false">Unreviewed</option>
          </Select>
          <Button
            variant={actionableOnly ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => {
              setActionableOnly((v) => !v);
              setPage(1);
            }}
          >
            {actionableOnly ? 'Actionable ≥60 ✓' : 'Actionable ≥60'}
          </Button>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <X size={14} /> Clear
            </Button>
          )}
        </div>
      </Card>

      {isError && (
        <div className="mb-4">
          <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
        </div>
      )}

      <Card>
        <CardHeader
          icon={<Users size={20} className="text-indigo-600" />}
          iconBg="bg-indigo-100"
          title="Leads"
          subtitle={
            isLoading
              ? 'Loading…'
              : `${formatNumber(data?.leads.length ?? 0)} shown · ${formatNumber(
                  data?.total ?? 0,
                )} ${hasFilters ? 'matching' : 'total'}`
          }
        />
        <div className="mt-4">
          {isLoading ? (
            <LoadingSkeleton variant="table" />
          ) : !data || data.leads.length === 0 ? (
            <EmptyState
              icon={Users}
              title={hasFilters ? 'No leads match' : 'No leads captured yet'}
              description={
                hasFilters
                  ? 'Try clearing filters or widening the search.'
                  : 'Leads are captured automatically when visitors share contact info or show product interest.'
              }
            />
          ) : (
            <div className="-mx-6 overflow-x-auto">
              <Table>
                <Table.Head>
                  <Table.Row>
                    <Table.HeaderCell>Score</Table.HeaderCell>
                    <Table.HeaderCell>Name</Table.HeaderCell>
                    <Table.HeaderCell>Contact</Table.HeaderCell>
                    <Table.HeaderCell>Type</Table.HeaderCell>
                    <Table.HeaderCell>Priority</Table.HeaderCell>
                    <Table.HeaderCell>Interests</Table.HeaderCell>
                    <Table.HeaderCell>Source</Table.HeaderCell>
                    <Table.HeaderCell>Captured</Table.HeaderCell>
                    <Table.HeaderCell>Webhook</Table.HeaderCell>
                    <Table.HeaderCell>Actions</Table.HeaderCell>
                  </Table.Row>
                </Table.Head>
                <Table.Body>
                  {data.leads.map((lead) => {
                    const canRetry =
                      lead.webhookStatus === 'dead' ||
                      lead.webhookStatus === 'failed_retrying';
                    return (
                      <Table.Row key={lead.id}>
                        <Table.Cell>
                          <span
                            title={renderBreakdown(lead.scoreBreakdown)}
                            className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums ${scoreBadgeColor(
                              lead.score ?? 0,
                            )}`}
                          >
                            {lead.score ?? 0}
                          </span>
                        </Table.Cell>
                        <Table.Cell>
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span>{lead.name ?? '—'}</span>
                              {lead.reviewed && (
                                <CheckCircle2
                                  size={12}
                                  className="text-emerald-500 shrink-0"
                                  aria-label="Reviewed"
                                />
                              )}
                            </div>
                            {lead.organization ? (
                              <div className="text-xs text-gray-500">{lead.organization}</div>
                            ) : null}
                          </div>
                        </Table.Cell>
                        <Table.Cell>
                          <div className="space-y-0.5">
                            {lead.email ? <div className="text-sm">{lead.email}</div> : null}
                            {lead.phone ? (
                              <div className="text-xs text-gray-500">{lead.phone}</div>
                            ) : null}
                            {!lead.email && !lead.phone ? (
                              <span className="text-gray-400">—</span>
                            ) : null}
                          </div>
                        </Table.Cell>
                        <Table.Cell>
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                              TYPE_BADGE_COLORS[lead.type] ?? 'bg-gray-100 text-gray-700'
                            }`}
                          >
                            {lead.type}
                          </span>
                        </Table.Cell>
                        <Table.Cell>
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                              PRIORITY_BADGE_COLORS[lead.priority] ?? 'bg-gray-100 text-gray-700'
                            }`}
                          >
                            {lead.priority}
                          </span>
                        </Table.Cell>
                        <Table.Cell>
                          <div>
                            {lead.productInterests.length > 0
                              ? lead.productInterests.join(', ')
                              : (lead.interestedProduct ?? '—')}
                          </div>
                          {lead.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {lead.tags.slice(0, 3).map((tag) => (
                                <TagPill key={tag} tag={tag} size="xs" />
                              ))}
                              {lead.tags.length > 3 && (
                                <span className="text-[10px] text-gray-400 self-center">
                                  +{lead.tags.length - 3}
                                </span>
                              )}
                            </div>
                          )}
                        </Table.Cell>
                        <Table.Cell>
                          <span className="inline-block px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 text-xs font-medium">
                            {lead.source}
                          </span>
                        </Table.Cell>
                        <Table.Cell className="whitespace-nowrap text-xs text-gray-500">
                          {formatRelativeTime(lead.createdAt)}
                        </Table.Cell>
                        <Table.Cell>
                          <div className="flex items-center gap-1">
                            <span
                              title={lead.webhookLastError ?? undefined}
                              className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                                WEBHOOK_STATUS_BADGE[lead.webhookStatus] ??
                                'bg-gray-100 text-gray-600'
                              }`}
                            >
                              {lead.webhookStatus}
                              {lead.webhookRetryCount > 0
                                ? ` (${lead.webhookRetryCount})`
                                : ''}
                            </span>
                            {canRetry && (
                              <button
                                type="button"
                                onClick={() => retryMutation.mutate(lead.id)}
                                disabled={retryingId === lead.id}
                                className="p-1 rounded text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors disabled:opacity-50"
                                title="Retry webhook delivery"
                                aria-label="Retry webhook delivery"
                              >
                                <RefreshCw
                                  size={14}
                                  className={retryingId === lead.id ? 'animate-spin' : ''}
                                />
                              </button>
                            )}
                          </div>
                        </Table.Cell>
                        <Table.Cell>
                          {lead.conversationId ? (
                            <button
                              onClick={() => navigate(`/conversations/${lead.conversationId}`)}
                              className="text-indigo-600 hover:text-indigo-800 transition-colors"
                              title="View conversation"
                              aria-label="View conversation"
                            >
                              <ExternalLink size={16} />
                            </button>
                          ) : (
                            <span className="text-gray-300">—</span>
                          )}
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </Table>
            </div>
          )}
        </div>
      </Card>

      {totalPages > 1 && (
        <div className="mt-4">
          <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
        </div>
      )}

      <Modal
        open={showHelp}
        onClose={() => setShowHelp(false)}
        title="Leads, scoring, and webhooks"
        size="lg"
      >
        <dl className="space-y-4 text-sm">
          <div>
            <dt className="font-medium text-gray-900">Score (0–100)</dt>
            <dd className="text-gray-600">
              A weighted sum of signals (email, phone, name, organization, product interest,
              WooCommerce customer match, bulk inquiry, handoff requested…). Hover the score
              badge to see the full breakdown. ≥60 = actionable, 40–59 = normal, &lt;40 lands in
              the review queue.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-gray-900">Type</dt>
            <dd className="text-gray-600">
              <code>warm</code> → early interest · <code>contact</code> → shared email/phone ·{' '}
              <code>customer</code> → matched an existing WooCommerce customer ·{' '}
              <code>b2b</code> → bulk inquiry signals · <code>rejected</code> → manually rejected
              in the review queue.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-gray-900">Priority</dt>
            <dd className="text-gray-600">
              Derived from the score: <code>low</code> &lt; 20, <code>normal</code> 20–39,{' '}
              <code>high</code> 40–79, <code>urgent</code> 80+ or flagged by explicit signals.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-gray-900">Webhook lifecycle</dt>
            <dd className="text-gray-600">
              <code>none</code> → no webhook configured · <code>queued</code> → pushed to BullMQ ·{' '}
              <code>delivered</code> → 2xx response · <code>failed_retrying</code> → 3 automatic
              retries with exponential backoff · <code>dead</code> → retries exhausted. Use the{' '}
              <RefreshCw size={12} className="inline -translate-y-0.5" /> button to re-queue a
              dead or retrying lead once you've fixed the destination.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-gray-900">Export CSV</dt>
            <dd className="text-gray-600">
              Exports the currently-loaded page with applied filters. Adjust filters and re-export
              for larger or different slices.
            </dd>
          </div>
        </dl>
      </Modal>
    </div>
  );
}
