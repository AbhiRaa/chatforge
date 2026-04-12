import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Search, MessageSquare, ChevronRight } from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';

interface ConversationListItem {
  id: string;
  visitorId: string;
  startedAt: string;
  endedAt: string | null;
  messageCount: number;
  lastMessage: string | null;
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  const now = new Date();
  const diff = now.getTime() - d.getTime();

  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return d.toLocaleDateString();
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
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Conversations</h2>
        <span className="text-sm text-gray-500">{data?.total ?? 0} total</span>
      </div>

      <div className="mb-4">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by visitor ID..."
            className="w-full pl-9 pr-4 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
          />
        </div>
      </div>

      {isError && (
        <div className="mb-4">
          <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
        {isLoading ? (
          <div className="p-8 text-center text-gray-500">Loading...</div>
        ) : data?.conversations.length === 0 ? (
          <div className="p-8 text-center text-gray-500">
            <MessageSquare size={32} className="mx-auto mb-2 text-gray-300" />
            <p>No conversations found</p>
          </div>
        ) : (
          data?.conversations.map((conv) => (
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
          ))
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-4">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
            className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg disabled:opacity-50 hover:bg-gray-50"
          >
            Previous
          </button>
          <span className="text-sm text-gray-500">
            Page {page} of {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page === totalPages}
            className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg disabled:opacity-50 hover:bg-gray-50"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
