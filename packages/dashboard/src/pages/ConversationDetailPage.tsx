import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, User, Bot } from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';

interface Message {
  id: string;
  role: string;
  content: string;
  createdAt: string;
}

interface ConversationDetail {
  id: string;
  visitorId: string;
  startedAt: string;
  endedAt: string | null;
  messages: Message[];
}

export function ConversationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const { data: conversation, isLoading, isError, error, refetch } = useQuery<ConversationDetail>({
    queryKey: ['conversation', id],
    queryFn: () => api.get(`/admin/conversations/${id}`).then((r) => r.data),
    enabled: !!id,
  });

  if (isLoading) {
    return <div className="animate-pulse h-96 bg-gray-200 rounded-xl" />;
  }

  if (isError) {
    return <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />;
  }

  if (!conversation) {
    return (
      <div className="text-center py-12 text-gray-500">Conversation not found</div>
    );
  }

  return (
    <div>
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={() => navigate('/conversations')}
          className="p-2 rounded-lg hover:bg-gray-100 transition-colors"
        >
          <ArrowLeft size={20} />
        </button>
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Conversation</h2>
          <p className="text-sm text-gray-500">
            Visitor {conversation.visitorId.slice(0, 8)}... &middot;{' '}
            {new Date(conversation.startedAt).toLocaleString()} &middot;{' '}
            {conversation.messages.length} messages
          </p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
        {conversation.messages
          .filter((m) => m.role !== 'system')
          .map((msg) => (
            <div key={msg.id} className="flex gap-3 px-5 py-4">
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                  msg.role === 'user'
                    ? 'bg-gray-100 text-gray-600'
                    : 'bg-indigo-100 text-indigo-600'
                }`}
              >
                {msg.role === 'user' ? <User size={16} /> : <Bot size={16} />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-sm font-medium text-gray-900">
                    {msg.role === 'user' ? 'Visitor' : 'Assistant'}
                  </span>
                  <span className="text-xs text-gray-400">
                    {new Date(msg.createdAt).toLocaleTimeString()}
                  </span>
                </div>
                <p className="text-sm text-gray-700 whitespace-pre-wrap">{msg.content}</p>
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
