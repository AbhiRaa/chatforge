import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Download, ExternalLink, Users } from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { exportToCsv } from '../lib/export.js';
import {
  PageHeader,
  SearchInput,
  Table,
  Pagination,
  EmptyState,
  LoadingSkeleton,
  Button,
} from '../components/ui/index.js';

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

const WEBHOOK_STATUS_BADGE: Record<Lead['webhookStatus'], string> = {
  none: 'bg-gray-100 text-gray-600',
  queued: 'bg-blue-100 text-blue-700',
  delivered: 'bg-green-100 text-green-700',
  failed_retrying: 'bg-yellow-100 text-yellow-700',
  dead: 'bg-red-100 text-red-700',
};

const PAGE_SIZE = 20;

const TYPE_BADGE_COLORS: Record<string, string> = {
  warm: 'bg-gray-100 text-gray-700',
  contact: 'bg-blue-100 text-blue-700',
  customer: 'bg-green-100 text-green-700',
  b2b: 'bg-amber-100 text-amber-700',
};

const PRIORITY_BADGE_COLORS: Record<string, string> = {
  high: 'bg-yellow-100 text-yellow-700',
  urgent: 'bg-red-100 text-red-700',
};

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

function sortLeads(leads: Lead[]): Lead[] {
  return [...leads].sort((a, b) => {
    const scoreDiff = (b.score ?? 0) - (a.score ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

function scoreBadgeColor(score: number): string {
  if (score >= 60) return 'bg-green-100 text-green-700';
  if (score >= 40) return 'bg-yellow-100 text-yellow-700';
  return 'bg-gray-100 text-gray-600';
}

function renderBreakdown(breakdown: Lead['scoreBreakdown']): string {
  if (!breakdown) return '';
  const parts = Object.entries(breakdown)
    .filter(([, v]) => typeof v === 'number')
    .map(([k, v]) => `${k}: ${v}`);
  return parts.join(' | ');
}

export function LeadsPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [priorityFilter, setPriorityFilter] = useState<string>('');
  const [actionableOnly, setActionableOnly] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery<{
    leads: Lead[];
    total: number;
  }>({
    queryKey: ['leads'],
    queryFn: () =>
      api
        .get('/admin/leads', { params: { limit: 50, offset: 0 } })
        .then((r) => r.data),
  });

  const filteredLeads = sortLeads(
    (data?.leads ?? []).filter((lead) => {
      if (actionableOnly && (lead.score ?? 0) < 60) return false;
      if (typeFilter && lead.type !== typeFilter) return false;
      if (priorityFilter && lead.priority !== priorityFilter) return false;
      if (!search) return true;
      const term = search.toLowerCase();
      return (
        (lead.email?.toLowerCase().includes(term) ?? false) ||
        (lead.name?.toLowerCase().includes(term) ?? false) ||
        (lead.organization?.toLowerCase().includes(term) ?? false) ||
        (lead.phone?.includes(term) ?? false)
      );
    }),
  );

  const totalPages = Math.ceil(filteredLeads.length / PAGE_SIZE);
  const paginatedLeads = filteredLeads.slice(
    (page - 1) * PAGE_SIZE,
    page * PAGE_SIZE,
  );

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

  if (isLoading) {
    return (
      <div>
        <PageHeader title="Leads" />
        <LoadingSkeleton variant="table" />
      </div>
    );
  }

  if (isError) {
    return (
      <div>
        <PageHeader title="Leads" />
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Leads"
        actions={
          <Button
            variant="secondary"
            icon={<Download size={16} />}
            onClick={handleExportCsv}
          >
            Export CSV
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          placeholder="Filter by email, name, organization, or phone..."
          className="flex-1 min-w-[200px]"
        />

        <select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">All types</option>
          <option value="warm">Warm</option>
          <option value="contact">Contact</option>
          <option value="customer">Customer</option>
          <option value="b2b">B2B</option>
        </select>

        <select
          value={priorityFilter}
          onChange={(e) => {
            setPriorityFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">All priorities</option>
          <option value="low">Low</option>
          <option value="normal">Normal</option>
          <option value="high">High</option>
          <option value="urgent">Urgent</option>
        </select>

        <Button
          variant={actionableOnly ? 'primary' : 'secondary'}
          onClick={() => {
            setActionableOnly((v) => !v);
            setPage(1);
          }}
        >
          {actionableOnly ? 'Showing actionable (≥60)' : 'Actionable only'}
        </Button>
      </div>

      {filteredLeads.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 py-4">
          <EmptyState
            icon={Users}
            title="No leads captured yet"
            description="Leads are automatically captured when visitors show product interest or share contact info in chat."
          />
        </div>
      ) : (
        <>
          <div className="bg-white rounded-xl border border-gray-200">
            <Table>
              <Table.Head>
                <Table.Row>
                  <Table.HeaderCell>Score</Table.HeaderCell>
                  <Table.HeaderCell>Name</Table.HeaderCell>
                  <Table.HeaderCell>Contact</Table.HeaderCell>
                  <Table.HeaderCell>Type</Table.HeaderCell>
                  <Table.HeaderCell>Priority</Table.HeaderCell>
                  <Table.HeaderCell>Product Interests</Table.HeaderCell>
                  <Table.HeaderCell>Source</Table.HeaderCell>
                  <Table.HeaderCell>Captured</Table.HeaderCell>
                  <Table.HeaderCell>Webhook</Table.HeaderCell>
                  <Table.HeaderCell>Actions</Table.HeaderCell>
                </Table.Row>
              </Table.Head>
              <Table.Body>
                {paginatedLeads.map((lead) => (
                  <Table.Row key={lead.id}>
                    <Table.Cell>
                      <span
                        title={renderBreakdown(lead.scoreBreakdown)}
                        className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums ${scoreBadgeColor(lead.score ?? 0)}`}
                      >
                        {lead.score ?? 0}
                      </span>
                    </Table.Cell>
                    <Table.Cell>
                      <div className="space-y-0.5">
                        <div>{lead.name ?? '-'}</div>
                        {lead.organization ? (
                          <div className="text-xs text-gray-500">{lead.organization}</div>
                        ) : null}
                      </div>
                    </Table.Cell>
                    <Table.Cell>
                      <div className="space-y-0.5">
                        {lead.email ? (
                          <div className="text-sm">{lead.email}</div>
                        ) : null}
                        {lead.phone ? (
                          <div className="text-xs text-gray-500">{lead.phone}</div>
                        ) : null}
                        {!lead.email && !lead.phone ? (
                          <span className="text-gray-400">-</span>
                        ) : null}
                      </div>
                    </Table.Cell>
                    <Table.Cell>
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${TYPE_BADGE_COLORS[lead.type] ?? 'bg-gray-100 text-gray-700'}`}
                      >
                        {lead.type}
                      </span>
                    </Table.Cell>
                    <Table.Cell>
                      {PRIORITY_BADGE_COLORS[lead.priority] ? (
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${PRIORITY_BADGE_COLORS[lead.priority]}`}
                        >
                          {lead.priority}
                        </span>
                      ) : (
                        <span className="text-xs text-gray-500">{lead.priority}</span>
                      )}
                    </Table.Cell>
                    <Table.Cell>
                      <div>
                        {lead.productInterests.length > 0
                          ? lead.productInterests.join(', ')
                          : lead.interestedProduct ?? '-'}
                      </div>
                      {lead.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {lead.tags.map((tag) => (
                            <span
                              key={tag}
                              className="inline-block px-1.5 py-0.5 rounded bg-gray-50 border border-gray-200 text-gray-600 text-[10px]"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </Table.Cell>
                    <Table.Cell>
                      <span className="inline-block px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 text-xs font-medium">
                        {lead.source}
                      </span>
                    </Table.Cell>
                    <Table.Cell className="whitespace-nowrap">
                      {formatRelativeTime(lead.createdAt)}
                    </Table.Cell>
                    <Table.Cell>
                      <span
                        title={lead.webhookLastError ?? undefined}
                        className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${WEBHOOK_STATUS_BADGE[lead.webhookStatus] ?? 'bg-gray-100 text-gray-600'}`}
                      >
                        {lead.webhookStatus}
                        {lead.webhookRetryCount > 0 ? ` (${lead.webhookRetryCount})` : ''}
                      </span>
                    </Table.Cell>
                    <Table.Cell>
                      {lead.conversationId ? (
                        <button
                          onClick={() => navigate(`/conversations/${lead.conversationId}`)}
                          className="text-indigo-600 hover:text-indigo-800 transition-colors"
                          title="View conversation"
                        >
                          <ExternalLink size={16} />
                        </button>
                      ) : (
                        <span className="text-gray-300">-</span>
                      )}
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          </div>

          {totalPages > 1 && (
            <div className="mt-4">
              <Pagination
                page={page}
                totalPages={totalPages}
                onPageChange={setPage}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
