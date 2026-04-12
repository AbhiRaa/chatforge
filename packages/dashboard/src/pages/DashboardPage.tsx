import { useQuery } from '@tanstack/react-query';
import {
  MessageSquare,
  Clock,
  Users,
  FileText,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';

interface DashboardMetrics {
  totalChatsToday: number;
  totalChatsYesterday: number;
  avgResponseTimeMs: number;
  activeVisitors: number;
  totalDocuments: number;
  totalConversations: number;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}m`;
}

function TrendIndicator({ current, previous }: { current: number; previous: number }) {
  if (previous === 0) return <Minus size={14} className="text-gray-400" />;
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct > 0)
    return (
      <span className="flex items-center gap-0.5 text-xs text-green-600">
        <TrendingUp size={14} /> +{pct}%
      </span>
    );
  if (pct < 0)
    return (
      <span className="flex items-center gap-0.5 text-xs text-red-600">
        <TrendingDown size={14} /> {pct}%
      </span>
    );
  return <Minus size={14} className="text-gray-400" />;
}

export function DashboardPage() {
  const { data: metrics, isLoading, isError, error, refetch } = useQuery<DashboardMetrics>({
    queryKey: ['dashboard-metrics'],
    queryFn: () => api.get('/admin/dashboard').then((r) => r.data),
    refetchInterval: 30000,
  });

  if (isLoading) {
    return (
      <div className="animate-pulse space-y-6">
        <div className="h-8 w-48 bg-gray-200 rounded" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-32 bg-gray-200 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div>
        <h2 className="text-2xl font-bold text-gray-900 mb-6">Dashboard</h2>
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }

  const cards = [
    {
      label: 'Chats Today',
      value: metrics?.totalChatsToday ?? 0,
      icon: MessageSquare,
      color: 'bg-indigo-50 text-indigo-600',
      trend: (
        <TrendIndicator
          current={metrics?.totalChatsToday ?? 0}
          previous={metrics?.totalChatsYesterday ?? 0}
        />
      ),
      sub: `${metrics?.totalChatsYesterday ?? 0} yesterday`,
    },
    {
      label: 'Avg Response Time',
      value: formatDuration(metrics?.avgResponseTimeMs ?? 0),
      icon: Clock,
      color: 'bg-emerald-50 text-emerald-600',
    },
    {
      label: 'Active Visitors',
      value: metrics?.activeVisitors ?? 0,
      icon: Users,
      color: 'bg-amber-50 text-amber-600',
      sub: 'Last hour',
    },
    {
      label: 'Knowledge Docs',
      value: metrics?.totalDocuments ?? 0,
      icon: FileText,
      color: 'bg-purple-50 text-purple-600',
      sub: `${metrics?.totalConversations ?? 0} total conversations`,
    },
  ];

  return (
    <div>
      <h2 className="text-2xl font-bold text-gray-900 mb-6">Dashboard</h2>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => (
          <div
            key={card.label}
            className="bg-white rounded-xl border border-gray-200 p-5 hover:shadow-sm transition-shadow"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-gray-500">{card.label}</span>
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${card.color}`}>
                <card.icon size={18} />
              </div>
            </div>
            <div className="flex items-end justify-between">
              <div>
                <p className="text-2xl font-bold text-gray-900">{card.value}</p>
                {card.sub && <p className="text-xs text-gray-500 mt-1">{card.sub}</p>}
              </div>
              {card.trend}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
