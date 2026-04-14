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
  email: string;
  phone?: string | null;
  interestedProduct?: string | null;
  source: string;
  webhookPushed: boolean;
  createdAt: string;
}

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

export function LeadsPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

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

  const filteredLeads = (data?.leads ?? []).filter((lead) => {
    if (!search) return true;
    const term = search.toLowerCase();
    return (
      lead.email.toLowerCase().includes(term) ||
      (lead.name?.toLowerCase().includes(term) ?? false)
    );
  });

  const totalPages = Math.ceil(filteredLeads.length / PAGE_SIZE);
  const paginatedLeads = filteredLeads.slice(
    (page - 1) * PAGE_SIZE,
    page * PAGE_SIZE,
  );

  function handleExportCsv() {
    if (!data?.leads.length) return;
    const rows = data.leads.map((lead) => ({
      name: lead.name ?? '',
      email: lead.email,
      phone: lead.phone ?? '',
      source: lead.source,
      interestedProduct: lead.interestedProduct ?? '',
      webhookPushed: lead.webhookPushed,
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

      <SearchInput
        value={search}
        onChange={(value) => {
          setSearch(value);
          setPage(1);
        }}
        placeholder="Filter by email or name..."
        className="mb-4"
      />

      {filteredLeads.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 py-4">
          <EmptyState
            icon={Users}
            title="No leads captured yet"
            description="Leads are automatically captured when visitors share their email in chat."
          />
        </div>
      ) : (
        <>
          <div className="bg-white rounded-xl border border-gray-200">
            <Table>
              <Table.Head>
                <Table.Row>
                  <Table.HeaderCell>Name</Table.HeaderCell>
                  <Table.HeaderCell>Email</Table.HeaderCell>
                  <Table.HeaderCell>Phone</Table.HeaderCell>
                  <Table.HeaderCell>Source</Table.HeaderCell>
                  <Table.HeaderCell>Product Interest</Table.HeaderCell>
                  <Table.HeaderCell>Captured</Table.HeaderCell>
                  <Table.HeaderCell>Actions</Table.HeaderCell>
                </Table.Row>
              </Table.Head>
              <Table.Body>
                {paginatedLeads.map((lead) => (
                  <Table.Row key={lead.id}>
                    <Table.Cell>{lead.name ?? '-'}</Table.Cell>
                    <Table.Cell>{lead.email}</Table.Cell>
                    <Table.Cell>{lead.phone ?? '-'}</Table.Cell>
                    <Table.Cell>
                      <span className="inline-block px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 text-xs font-medium">
                        {lead.source}
                      </span>
                    </Table.Cell>
                    <Table.Cell>{lead.interestedProduct ?? '-'}</Table.Cell>
                    <Table.Cell className="whitespace-nowrap">
                      {formatRelativeTime(lead.createdAt)}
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
