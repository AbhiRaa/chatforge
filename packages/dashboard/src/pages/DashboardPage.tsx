import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MessageSquare,
  Clock,
  Users,
  FileText,
  ArrowRight,
  HelpCircle,
  BarChart3,
  Target,
  HandMetal,
  TrendingUp,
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
import {
  Card,
  LoadingSkeleton,
  PageHeader,
  Badge,
  Button,
  TrendIndicator,
  Modal,
  EmptyState,
  StatTile,
  StatTileGrid,
} from '../components/ui/index.js';
import { formatDate, formatDuration, formatNumber } from '../lib/format.js';
import { useChartColors } from '../lib/chart-colors.js';

interface DashboardMetrics {
  totalChatsToday: number;
  totalChatsYesterday: number;
  avgResponseTimeMs: number;
  activeVisitors: number;
  totalDocuments: number;
  totalConversations: number;
  leadsToday: number;
  leadsYesterday: number;
  handoffsActive: number;
}

interface ConversationItem {
  id: string;
  visitorId: string;
  startedAt: string;
  endedAt: string | null;
  messageCount: number;
  lastMessage: string | null;
  needsHuman?: boolean;
  hasLead?: boolean;
  leadId?: string | null;
  durationMs?: number | null;
}

interface LeadItem {
  id: string;
  email: string | null;
  name: string | null;
  phone: string | null;
  score?: number;
  priority?: string;
  productInterests?: string[];
  createdAt: string;
}

interface AnalyticsData {
  chatsOverTime: { date: string; count: number }[];
  popularQuestions: { question: string; count: number }[];
  busiestHours: { hour: number; count: number }[];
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

function leadScoreVariant(score: number): 'success' | 'info' | 'warning' | 'neutral' {
  if (score >= 80) return 'success';
  if (score >= 60) return 'info';
  if (score >= 40) return 'warning';
  return 'neutral';
}

export function DashboardPage() {
  const navigate = useNavigate();
  const [showHelp, setShowHelp] = useState(false);
  const chartColors = useChartColors();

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
    queryFn: () => api.get('/admin/conversations', { params: { limit: 5 } }).then((r) => r.data),
  });

  const { data: leadsData } = useQuery<{ leads: LeadItem[]; total: number }>({
    queryKey: ['dashboard-leads'],
    queryFn: () => api.get('/admin/leads', { params: { limit: 5 } }).then((r) => r.data),
  });

  const helpIcon = (
    <button
      type="button"
      onClick={() => setShowHelp(true)}
      className="text-gray-400 hover:text-gray-600 transition-colors"
      aria-label="What do these metrics mean?"
    >
      <HelpCircle size={18} />
    </button>
  );

  if (isLoading) {
    return (
      <div>
        <PageHeader title="Dashboard" subtitle="Today at a glance" titleAddon={helpIcon} />
        <LoadingSkeleton variant="page" />
      </div>
    );
  }

  if (isError) {
    return (
      <div>
        <PageHeader title="Dashboard" subtitle="Today at a glance" titleAddon={helpIcon} />
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }

  const chartData =
    analytics?.chatsOverTime?.map((d) => ({
      date: new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      chats: d.count,
    })) ?? [];

  const recentConversations = conversationsData?.conversations ?? [];
  const recentLeads = leadsData?.leads ?? [];

  const m = metrics!;

  return (
    <div>
      <PageHeader title="Dashboard" subtitle="Today at a glance" titleAddon={helpIcon} />

      <StatTileGrid count={6}>
        <StatTile
          icon={<MessageSquare size={18} className="text-indigo-600" />}
          iconBg="bg-indigo-100"
          label="Chats Today"
          value={formatNumber(m.totalChatsToday)}
          sub={`${formatNumber(m.totalChatsYesterday)} yesterday`}
          trend={<TrendIndicator current={m.totalChatsToday} previous={m.totalChatsYesterday} />}
        />
        <StatTile
          icon={<Clock size={18} className="text-emerald-600" />}
          iconBg="bg-emerald-100"
          label="Avg Response"
          value={m.avgResponseTimeMs > 0 ? formatDuration(m.avgResponseTimeMs) : '—'}
          sub="User → assistant"
        />
        <StatTile
          icon={<Users size={18} className="text-blue-600" />}
          iconBg="bg-blue-100"
          label="Active Visitors"
          value={formatNumber(m.activeVisitors)}
          sub="Last hour"
        />
        <StatTile
          icon={<Target size={18} className="text-emerald-600" />}
          iconBg="bg-emerald-100"
          label="Leads Today"
          value={formatNumber(m.leadsToday)}
          sub={`${formatNumber(m.leadsYesterday)} yesterday`}
          trend={<TrendIndicator current={m.leadsToday} previous={m.leadsYesterday} />}
        />
        <StatTile
          icon={<HandMetal size={18} className="text-amber-600" />}
          iconBg="bg-amber-100"
          label="Handoffs Active"
          value={formatNumber(m.handoffsActive)}
          sub="Needs human"
          accent="amber"
        />
        <StatTile
          icon={<FileText size={18} className="text-purple-600" />}
          iconBg="bg-purple-100"
          label="Knowledge Docs"
          value={formatNumber(m.totalDocuments)}
          sub={`${formatNumber(m.totalConversations)} total chats`}
        />
      </StatTileGrid>

      <div>
        <Card>
          <div className="flex items-center justify-between gap-3">
            <CardHeader
              icon={<BarChart3 size={20} className="text-indigo-600" />}
              iconBg="bg-indigo-100"
              title="Chats Over Time"
              subtitle="Last 14 days"
            />
            <Button variant="ghost" size="sm" onClick={() => navigate('/analytics')}>
              View analytics <ArrowRight size={14} />
            </Button>
          </div>
          <div className="mt-4 h-64">
            {chartData.length === 0 || chartData.every((d) => d.chats === 0) ? (
              <EmptyState
                icon={TrendingUp}
                title="No chat activity yet"
                description="Start chatting with your widget to see trends here."
              />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 12, fill: chartColors.axisText }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 12, fill: chartColors.axisText }}
                    tickLine={false}
                    axisLine={false}
                    allowDecimals={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '8px',
                      border: `1px solid ${chartColors.tooltipBorder}`,
                      background: chartColors.tooltipBg,
                      color: chartColors.tooltipText,
                      fontSize: '13px',
                    }}
                    labelStyle={{ color: chartColors.tooltipText }}
                    itemStyle={{ color: chartColors.tooltipText }}
                  />
                  <Line
                    type="monotone"
                    dataKey="chats"
                    stroke={chartColors.primary}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <div className="flex items-center justify-between gap-3">
            <CardHeader
              icon={<MessageSquare size={20} className="text-blue-600" />}
              iconBg="bg-blue-100"
              title="Recent Conversations"
              subtitle={
                recentConversations.length === 0
                  ? 'No conversations yet'
                  : `${recentConversations.length} most recent`
              }
            />
            <Button variant="ghost" size="sm" onClick={() => navigate('/conversations')}>
              View all <ArrowRight size={14} />
            </Button>
          </div>
          {recentConversations.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                icon={MessageSquare}
                title="No conversations yet"
                description="Your visitors' chat history will appear here."
              />
            </div>
          ) : (
            <div className="mt-4 divide-y divide-gray-100 -mx-5 -mb-5">
              {recentConversations.map((conv) => (
                <button
                  key={conv.id}
                  onClick={() => navigate(`/conversations/${conv.id}`)}
                  className="w-full text-left px-5 py-3 hover:bg-gray-50 transition-colors group"
                >
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="text-sm font-medium text-gray-900 truncate">
                      {conv.visitorId.slice(0, 8)}
                    </span>
                    <Badge variant={conv.endedAt ? 'neutral' : 'success'}>
                      {conv.endedAt ? 'ended' : 'active'}
                    </Badge>
                    {conv.needsHuman && <Badge variant="warning">handoff</Badge>}
                    {conv.hasLead && <Badge variant="info">lead</Badge>}
                    <ArrowRight
                      size={14}
                      className="ml-auto text-gray-300 group-hover:text-gray-500 transition-colors"
                    />
                  </div>
                  <p className="text-xs text-gray-500 truncate">
                    {conv.lastMessage ?? 'No messages'}
                  </p>
                  <div className="flex items-center gap-3 mt-1 text-xs text-gray-400">
                    <span>{conv.messageCount} messages</span>
                    <span>{formatDate(conv.startedAt)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-3">
            <CardHeader
              icon={<Target size={20} className="text-emerald-600" />}
              iconBg="bg-emerald-100"
              title="Recent Leads"
              subtitle={
                recentLeads.length === 0
                  ? 'No leads yet'
                  : `${recentLeads.length} most recent`
              }
            />
            <Button variant="ghost" size="sm" onClick={() => navigate('/leads')}>
              View all <ArrowRight size={14} />
            </Button>
          </div>
          {recentLeads.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                icon={Target}
                title="No leads captured"
                description="Leads captured in chat will appear here."
              />
            </div>
          ) : (
            <div className="mt-4 divide-y divide-gray-100 -mx-5 -mb-5">
              {recentLeads.map((lead) => (
                <div key={lead.id} className="px-5 py-3">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="text-sm font-medium text-gray-900 truncate">
                      {lead.name || lead.email || 'Anonymous'}
                    </span>
                    {typeof lead.score === 'number' && (
                      <Badge variant={leadScoreVariant(lead.score)}>
                        {lead.score}
                      </Badge>
                    )}
                  </div>
                  {lead.email && <p className="text-xs text-gray-500">{lead.email}</p>}
                  {lead.productInterests && lead.productInterests.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {lead.productInterests.slice(0, 2).map((p) => (
                        <span
                          key={p}
                          className="text-xs px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700"
                        >
                          {p}
                        </span>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-gray-400 mt-1">{formatDate(lead.createdAt)}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Modal
        open={showHelp}
        onClose={() => setShowHelp(false)}
        title="Dashboard metrics explained"
        size="lg"
      >
        <dl className="space-y-4 text-sm">
          <div>
            <dt className="font-medium text-gray-900">Chats Today</dt>
            <dd className="text-gray-600">
              Conversations started since midnight local time. The trend arrow compares to the full
              day yesterday.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-gray-900">Avg Response Time</dt>
            <dd className="text-gray-600">
              Average time between a user message and the assistant's reply for all turns today. A
              single user-then-assistant pair counts as one latency sample; conversation length
              does not inflate this number.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-gray-900">Active Visitors</dt>
            <dd className="text-gray-600">
              Distinct visitor IDs that started a conversation in the last hour.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-gray-900">Leads Today</dt>
            <dd className="text-gray-600">
              Leads captured since midnight, with a trend arrow comparing to yesterday's full-day
              count.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-gray-900">Handoffs Active</dt>
            <dd className="text-gray-600">
              Conversations flagged as needing a human (metadata <code>needsHuman=true</code>) that
              are still open and started within the last 24 hours.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-gray-900">Knowledge Docs</dt>
            <dd className="text-gray-600">
              Total documents in your knowledge base. Below it, the total conversations ever across
              all tenants.
            </dd>
          </div>
          <div className="pt-2 text-xs text-gray-500">
            Dashboard auto-refreshes every 30 seconds.
          </div>
        </dl>
      </Modal>
    </div>
  );
}
