import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { MessageSquare, ChevronRight } from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { PageHeader, SearchInput, LoadingSkeleton, EmptyState, Pagination } from '../components/ui/index.js';
import { formatDate } from '../lib/format.js';

interface ConversationListItem {
  id: string;
  visitorId: string;
  startedAt: string;
  endedAt: string | null;
  messageCount: number;
  lastMessage: string | null;
}

export function ConversationsPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, error, refetch } = useQuery<{ conversations: ConversationListItem[]; total: number }>({
    queryKey: ['conversations', page, search],
    queryFn: () =>
      api
        .get('/admin/conversations', { params: { page, limit: 20, search: search || undefined } })
        .then((r) => r.data),
  });

  const totalPages = Math.ceil((data?.total ?? 0) / 20);

  return (
    <div>
      <PageHeader
        title="Conversations"
        subtitle={`${data?.total ?? 0} total`}
      />

      <SearchInput
        value={search}
        onChange={(value) => {
          setSearch(value);
          setPage(1);
        }}
        placeholder="Search by visitor ID..."
        className="mb-4"
      />

      {isError && (
        <div className="mb-4">
          <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
        </div>
      )}

      {isLoading ? (
        <LoadingSkeleton variant="table" />
      ) : data?.conversations.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No conversations"
          description="Conversations will appear here when visitors start chatting."
        />
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
          {data?.conversations.map((conv) => (
            <button
              key={conv.id}
              onClick={() => navigate(`/conversations/${conv.id}`)}
              className="w-full flex items-center gap-4 px-5 py-4 hover:bg-gray-50 transition-colors text-left"
            >
              <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 shrink-0">
                <MessageSquare size={18} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-medium text-gray-900 truncate">
                    {conv.visitorId.slice(0, 8)}...
                  </span>
                  <span className="text-xs text-gray-500 shrink-0 ml-2">
                    {formatDate(conv.startedAt)}
                  </span>
                </div>
                <p className="text-sm text-gray-500 truncate">
                  {conv.lastMessage ?? 'No messages'}
                </p>
                <span className="text-xs text-gray-400 mt-0.5">
                  {conv.messageCount} messages
                </span>
              </div>
              <ChevronRight size={16} className="text-gray-400 shrink-0" />
            </button>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="mt-4">
          <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
        </div>
      )}
    </div>
  );
}
