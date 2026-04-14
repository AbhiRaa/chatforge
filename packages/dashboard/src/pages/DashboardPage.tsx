import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  MessageSquare,
  Clock,
  Users,
  FileText,
  TrendingUp,
  TrendingDown,
  Minus,
  ArrowRight,
} from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { Card, LoadingSkeleton, PageHeader, Badge, Button } from '../components/ui/index.js';
import { formatDate } from '../lib/format.js';

interface DashboardMetrics {
  totalChatsToday: number;
  totalChatsYesterday: number;
  avgResponseTimeMs: number;
  activeVisitors: number;
  totalDocuments: number;
  totalConversations: number;
}

interface ConversationItem {
  id: string;
  visitorId: string;
  startedAt: string;
  endedAt: string | null;
  messageCount: number;
  lastMessage: string | null;
}

interface LeadItem {
  id: string;
  email: string | null;
  name: string | null;
  phone: string | null;
  source: string;
  createdAt: string;
}

interface AnalyticsData {
  chatsOverTime: { date: string; count: number }[];
  popularQuestions: { question: string; count: number }[];
  busiestHours: { hour: number; count: number }[];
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
  const navigate = useNavigate();

  const { data: metrics, isLoading, isError, error, refetch } = useQuery<DashboardMetrics>({
    queryKey: ['dashboard-metrics'],
    queryFn: () => api.get('/admin/dashboard').then((r) => r.data),
    refetchInterval: 30000,
  });

  const { data: analytics } = useQuery<AnalyticsData>({
    queryKey: ['dashboard-analytics'],
    queryFn: () => api.get('/admin/analytics', { params: { days: 14 } }).then((r) => r.data),
  });

  const { data: conversationsData } = useQuery<{ conversations: ConversationItem[]; total: number }>({
    queryKey: ['dashboard-conversations'],
    queryFn: () => api.get('/admin/conversations', { params: { limit: 3 } }).then((r) => r.data),
  });

  const { data: leadsData } = useQuery<{ leads: LeadItem[]; total: number }>({
    queryKey: ['dashboard-leads'],
    queryFn: () => api.get('/admin/leads', { params: { limit: 3 } }).then((r) => r.data),
  });

  if (isLoading) {
    return (
      <div>
        <PageHeader title="Dashboard" />
        <LoadingSkeleton variant="card" count={4} />
      </div>
    );
  }

  if (isError) {
    return (
      <div>
        <PageHeader title="Dashboard" />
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

  const chartData = analytics?.chatsOverTime?.map((d) => ({
    date: new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    chats: d.count,
  })) ?? [];

  const recentConversations = conversationsData?.conversations ?? [];
  const recentLeads = leadsData?.leads ?? [];

  return (
    <div>
      <PageHeader title="Dashboard" />

      {/* Metric cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => (
          <Card key={card.label} className="hover:shadow-sm transition-shadow">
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
          </Card>
        ))}
      </div>

      {/* Chart row */}
      {chartData.length > 0 && (
        <div className="mt-6">
          <Card title="Chats Over Time" action={
            <Button variant="ghost" size="sm" onClick={() => navigate('/analytics')}>
              View analytics <ArrowRight size={14} />
            </Button>
          }>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <XAxis dataKey="date" tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 12 }} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{ borderRadius: '8px', border: '1px solid #e5e7eb', fontSize: '13px' }}
                  />
                  <Line
                    type="monotone"
                    dataKey="chats"
                    stroke="#4f46e5"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>
      )}

      {/* Two-column: Recent Conversations + Recent Leads */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Conversations */}
        <Card
          title="Recent Conversations"
          action={
            <Button variant="ghost" size="sm" onClick={() => navigate('/conversations')}>
              View all <ArrowRight size={14} />
            </Button>
          }
        >
          {recentConversations.length === 0 ? (
            <p className="text-sm text-gray-400 py-4 text-center">No conversations yet</p>
          ) : (
            <div className="divide-y divide-gray-100 -mx-5 -mb-5">
              {recentConversations.map((conv) => (
                <button
                  key={conv.id}
                  onClick={() => navigate(`/conversations/${conv.id}`)}
                  className="w-full text-left px-5 py-3 hover:bg-gray-50 transition-colors"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-medium text-gray-900 truncate">
                      {conv.visitorId.slice(0, 16)}...
                    </span>
                    <Badge variant={conv.endedAt ? 'neutral' : 'success'}>
                      {conv.endedAt ? 'ended' : 'active'}
                    </Badge>
                  </div>
                  <p className="text-xs text-gray-500 truncate">{conv.lastMessage ?? 'No messages'}</p>
                  <div className="flex items-center gap-3 mt-1 text-xs text-gray-400">
                    <span>{conv.messageCount} messages</span>
                    <span>{formatDate(conv.startedAt)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>

        {/* Recent Leads */}
        <Card
          title="Recent Leads"
          action={
            <Button variant="ghost" size="sm" onClick={() => navigate('/leads')}>
              View all <ArrowRight size={14} />
            </Button>
          }
        >
          {recentLeads.length === 0 ? (
            <p className="text-sm text-gray-400 py-4 text-center">No leads captured yet</p>
          ) : (
            <div className="divide-y divide-gray-100 -mx-5 -mb-5">
              {recentLeads.map((lead) => (
                <div key={lead.id} className="px-5 py-3">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-medium text-gray-900">
                      {lead.name || lead.email || 'Anonymous'}
                    </span>
                    <Badge variant="info">{lead.source}</Badge>
                  </div>
                  {lead.email && <p className="text-xs text-gray-500">{lead.email}</p>}
                  <p className="text-xs text-gray-400 mt-1">{formatDate(lead.createdAt)}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
