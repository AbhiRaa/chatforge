import { useQuery } from '@tanstack/react-query';
import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { LoadingSkeleton } from '../components/ui/index.js';
import { useAuth } from '../hooks/use-auth.js';
import { formatDuration, formatNumber } from '../lib/format.js';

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

interface RecentLead {
  id: string;
  conversationId?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  score?: number;
  productInterests: string[];
  createdAt: string;
}

interface RecentLeadsResponse {
  leads: RecentLead[];
}

function leadScoreChipClass(score: number): string {
  if (score >= 80) return 'chip chip-danger';
  if (score >= 60) return 'chip chip-warn';
  if (score >= 40) return 'chip chip-accent';
  return 'chip';
}

interface AnalyticsData {
  chatsOverTime: { date: string; count: number }[];
  leadsOverTime: { date: string; count: number }[];
  handoffsOverTime: { date: string; count: number }[];
  popularQuestions: { question: string; count: number }[];
  busiestHours: { hour: number; count: number }[];
}

type Range = 'today' | '7d' | '30d';
type ChartMetric = 'Chats' | 'Leads' | 'Handoffs';

const RANGE_TO_DAYS: Record<Range, number> = { today: 1, '7d': 7, '30d': 30 };
const RANGE_LABEL: Record<Range, string> = {
  today: 'Today',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
};
const METRIC_SERIES_KEY: Record<ChartMetric, keyof Pick<AnalyticsData, 'chatsOverTime' | 'leadsOverTime' | 'handoffsOverTime'>> = {
  Chats: 'chatsOverTime',
  Leads: 'leadsOverTime',
  Handoffs: 'handoffsOverTime',
};
const METRIC_EMPTY_MESSAGE: Record<ChartMetric, string> = {
  Chats: 'No chat activity yet.',
  Leads: 'No leads captured yet.',
  Handoffs: 'No handoffs triggered yet.',
};

function formatDateKicker(d: Date): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
      .format(d)
      .replace(/,/g, ' ·');
  } catch {
    return d.toDateString();
  }
}

function greetingFor(hour: number): string {
  if (hour < 5) return 'Working late';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function visitorShort(id: string): string {
  return id.slice(0, 8);
}

interface Kpi {
  kicker: string;
  value: string;
  sub: string;
  trend: string;
  trendClass: string;
  live?: boolean;
  rail?: boolean;
}

function trendLabel(current: number, previous: number): { label: string; cls: string } {
  if (previous === 0) {
    return current > 0 ? { label: 'new', cls: 'text-success' } : { label: '—', cls: 'text-fg-subtle' };
  }
  const delta = ((current - previous) / previous) * 100;
  if (Math.abs(delta) < 1) return { label: '±0%', cls: 'text-fg-subtle' };
  const sign = delta > 0 ? '+' : '';
  const cls = delta > 0 ? 'text-success' : 'text-danger';
  return { label: `${sign}${delta.toFixed(0)}%`, cls };
}

export function DashboardPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [range, setRange] = useState<Range>('today');
  const [chartMetric, setChartMetric] = useState<ChartMetric>('Chats');

  const { data: metrics, isLoading, isError, error, refetch } = useQuery<DashboardMetrics>({
    queryKey: ['dashboard-metrics'],
    queryFn: () => api.get('/admin/dashboard').then((r) => r.data),
    refetchInterval: 30000,
  });

  const days = RANGE_TO_DAYS[range];
  const { data: analytics } = useQuery<AnalyticsData>({
    queryKey: ['dashboard-analytics', range],
    queryFn: () =>
      api.get('/admin/analytics', { params: { days } }).then((r) => r.data),
  });

  const { data: conversationsData } = useQuery<{ conversations: ConversationItem[]; total: number }>({
    queryKey: ['dashboard-conversations'],
    queryFn: () => api.get('/admin/conversations', { params: { limit: 5 } }).then((r) => r.data),
  });

  const { data: leadsData } = useQuery<RecentLeadsResponse>({
    queryKey: ['dashboard-recent-leads'],
    queryFn: () => api.get('/admin/leads', { params: { limit: 5 } }).then((r) => r.data),
  });

  const recentConversations = conversationsData?.conversations ?? [];
  const recentLeads = leadsData?.leads ?? [];
  const now = new Date();
  const greeting = greetingFor(now.getHours());
  const name = user?.name ? firstName(user.name) : 'there';

  const chartData = useMemo(() => {
    const seriesKey = METRIC_SERIES_KEY[chartMetric];
    const series = analytics?.[seriesKey] ?? [];
    return series.map((d) => ({
      date: new Date(d.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      value: d.count,
    }));
  }, [analytics, chartMetric]);

  const peakPoint = useMemo(() => {
    if (chartData.length === 0) return null;
    let bestIdx = 0;
    for (let i = 1; i < chartData.length; i += 1) {
      if ((chartData[i]?.value ?? 0) > (chartData[bestIdx]?.value ?? 0)) bestIdx = i;
    }
    const p = chartData[bestIdx];
    return p ? { date: p.date, value: p.value } : null;
  }, [chartData]);

  const chartTotal = chartData.reduce((acc, d) => acc + d.value, 0);
  const chartPrev = chartTotal / 2;
  const chartRecent = chartData.slice(-Math.ceil(chartData.length / 2)).reduce((a, d) => a + d.value, 0);
  const chartTrend = trendLabel(chartRecent, chartPrev);

  if (isLoading) {
    return <LoadingSkeleton variant="page" />;
  }
  if (isError) {
    return <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />;
  }
  const m = metrics!;

  const trendChats = trendLabel(m.totalChatsToday, m.totalChatsYesterday);
  const trendLeads = trendLabel(m.leadsToday, m.leadsYesterday);

  const kpis: Kpi[] = [
    {
      kicker: 'Chats today',
      value: formatNumber(m.totalChatsToday),
      sub: `${formatNumber(m.totalChatsYesterday)} yesterday`,
      trend: trendChats.label,
      trendClass: trendChats.cls,
    },
    {
      kicker: 'Avg response',
      value: m.avgResponseTimeMs > 0 ? formatDuration(m.avgResponseTimeMs) : '—',
      sub: 'p50 latency',
      trend: 'live',
      trendClass: 'text-fg-muted',
    },
    {
      kicker: 'Active visitors',
      value: formatNumber(m.activeVisitors),
      sub: 'in the last hour',
      trend: 'live',
      trendClass: 'text-fg-muted',
      live: true,
    },
    {
      kicker: 'Leads today',
      value: formatNumber(m.leadsToday),
      sub: `${formatNumber(m.leadsYesterday)} yesterday`,
      trend: trendLeads.label,
      trendClass: trendLeads.cls,
    },
    {
      kicker: 'Handoffs open',
      value: formatNumber(m.handoffsActive),
      sub: m.handoffsActive > 0 ? 'needs human' : 'all clear',
      trend: m.handoffsActive > 0 ? 'attention' : '—',
      trendClass: 'text-accent-ink',
      rail: true,
    },
  ];

  const handoffHeadline =
    m.handoffsActive > 0
      ? `${m.handoffsActive === 1 ? 'One conversation needs' : `${m.handoffsActive} conversations need`} a human.`
      : `Everything's handled.`;

  const attentionItems = buildAttentionItems(recentConversations);

  return (
    <div className="cf-page">
      {/* Hero band */}
      <div className="px-8 pt-8 pb-6 border-b border-line bg-bg-elev">
        <div className="flex items-end justify-between flex-wrap gap-4">
          <div className="min-w-0">
            <div className="text-[11.5px] mono uppercase tracking-wider text-fg-subtle mb-2">
              {formatDateKicker(now)}
            </div>
            <h1 className="text-[34px] leading-[1.05] tracking-tight font-semibold text-fg">
              {greeting}, {name}. <span className="text-fg-muted">{handoffHeadline}</span>
            </h1>
            <p className="mt-3 text-[14px] text-fg-muted max-w-xl">
              Here's what's happening across ChatForge today.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="seg flex h-8 p-0.5 text-[12px]">
              {(['today', '7d', '30d'] as Range[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={range === r ? 'is-active px-3 rounded-[5px]' : 'px-3 rounded-[5px]'}
                >
                  {r === 'today' ? 'Today' : r}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="px-8 py-6 space-y-6">
        {/* KPI strip */}
        <section className="cf-card overflow-hidden">
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5">
            {kpis.map((k, i) => (
              <div
                key={k.kicker}
                className={`relative p-5 ${i < kpis.length - 1 ? 'border-b md:border-b-0 md:border-r border-line' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`text-[10.5px] mono uppercase tracking-wider truncate ${
                      k.rail ? 'text-accent-ink' : 'text-fg-subtle'
                    }`}
                  >
                    {k.kicker}
                  </div>
                  {k.live ? (
                    <span className="live-dot shrink-0" aria-hidden />
                  ) : (
                    <div className={`text-[10.5px] mono shrink-0 ${k.trendClass}`}>{k.trend}</div>
                  )}
                </div>
                <div
                  className={`mt-3 mono tnum text-[26px] font-medium leading-[1.1] ${
                    k.rail ? 'text-accent-ink' : 'text-fg'
                  }`}
                >
                  {k.value}
                </div>
                <div className="text-[11.5px] text-fg-subtle mt-1">{k.sub}</div>
                {k.rail && (
                  <div
                    className="absolute inset-y-0 right-0 w-[3px] bg-accent rounded-r-[10px]"
                    aria-hidden
                  />
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Attention + chart */}
        <section className="grid grid-cols-12 gap-6">
          <div className="col-span-12 xl:col-span-5 cf-card">
            <div className="px-5 py-3.5 border-b border-line">
              <div className="text-[11px] mono uppercase tracking-wider text-fg-subtle">
                Needs your attention
              </div>
              <div className="text-[14.5px] font-medium mt-0.5 text-fg">
                {attentionItems.length === 0
                  ? 'All clear'
                  : `${attentionItems.length} item${attentionItems.length === 1 ? '' : 's'} · triaged by urgency`}
              </div>
            </div>
            {attentionItems.length === 0 ? (
              <div className="px-5 py-10 text-center text-[13px] text-fg-subtle">
                Nothing needs a human right now.
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {attentionItems.map((item) => (
                  <li
                    key={item.id}
                    className={`px-5 py-3.5 hover:bg-bg-sunken cursor-pointer ${item.railClass}`}
                    onClick={() => navigate(`/conversations/${item.id}`)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        navigate(`/conversations/${item.id}`);
                      }
                    }}
                  >
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-[13.5px] font-medium text-fg truncate">
                          {item.title}
                        </div>
                        <p className="text-[12.5px] text-fg-muted mt-1 leading-snug truncate max-w-[360px]">
                          {item.excerpt}
                        </p>
                        <div className="text-[11px] mono text-fg-subtle mt-1.5">
                          visitor {visitorShort(item.visitorId)} · {item.time}
                        </div>
                      </div>
                      <span className={`chip shrink-0 ${item.chipClass}`}>{item.chip}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="col-span-12 xl:col-span-7 cf-card p-5">
            <div className="flex items-start justify-between gap-4 mb-2 flex-wrap">
              <div className="min-w-0">
                <div className="text-[11px] mono uppercase tracking-wider text-fg-subtle">
                  {chartMetric} over time
                </div>
                <div className="text-[14.5px] font-medium mt-1 text-fg">{RANGE_LABEL[range]}</div>
              </div>
              <div className="seg flex h-7 p-0.5 text-[11px] shrink-0">
                {(['Chats', 'Leads', 'Handoffs'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setChartMetric(c)}
                    className={
                      chartMetric === c
                        ? 'is-active px-2.5 rounded-[5px]'
                        : 'px-2.5 rounded-[5px]'
                    }
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-4 mt-3 mb-4">
              <div>
                <div className="text-[11px] mono uppercase tracking-wider text-fg-subtle">Total</div>
                <div className="mono tnum text-[20px] font-medium mt-1 text-fg">
                  {formatNumber(chartTotal)}
                </div>
              </div>
              <div>
                <div className="text-[11px] mono uppercase tracking-wider text-fg-subtle">Peak</div>
                <div className="mono tnum text-[20px] font-medium mt-1 text-fg">
                  {peakPoint ? `${peakPoint.date} · ${peakPoint.value}` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] mono uppercase tracking-wider text-fg-subtle">Trend</div>
                <div className={`mono tnum text-[20px] font-medium mt-1 ${chartTrend.cls}`}>
                  {chartTrend.label}
                </div>
              </div>
            </div>
            <div className="h-[240px]" data-chart="main">
              {chartData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-[13px] text-fg-subtle">
                  {METRIC_EMPTY_MESSAGE[chartMetric]}
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 20, right: 20, left: 0, bottom: 6 }}>
                    <defs>
                      <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--fg)" stopOpacity={0.12} />
                        <stop offset="100%" stopColor="var(--fg)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: 'var(--fg-subtle)', fontFamily: 'Geist Mono' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: 'var(--fg-subtle)', fontFamily: 'Geist Mono' }}
                      axisLine={false}
                      tickLine={false}
                      width={36}
                    />
                    <Tooltip
                      contentStyle={{
                        background: 'var(--bg-elev)',
                        border: '1px solid var(--line)',
                        borderRadius: 8,
                        fontSize: 12,
                        color: 'var(--fg)',
                      }}
                      labelStyle={{ color: 'var(--fg-muted)' }}
                    />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke="var(--fg)"
                      strokeWidth={1.5}
                      fill="url(#chartFill)"
                    />
                    {peakPoint && (
                      <>
                        <ReferenceLine
                          x={peakPoint.date}
                          stroke="var(--accent)"
                          strokeDasharray="3 3"
                        />
                        <ReferenceDot
                          x={peakPoint.date}
                          y={peakPoint.value}
                          r={4}
                          fill="var(--bg-elev)"
                          stroke="var(--accent)"
                          strokeWidth={1.5}
                          label={{
                            value: `Peak · ${peakPoint.value}`,
                            position: 'top',
                            fill: 'var(--accent-ink)',
                            fontSize: 11,
                            fontFamily: 'Geist Mono',
                          }}
                        />
                      </>
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </section>

        {/* Recent conversations + Recent leads + Top questions */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="cf-card overflow-hidden">
            <div className="flex items-start justify-between gap-4 px-5 py-3.5 border-b border-line">
              <div className="min-w-0">
                <div className="text-[11px] mono uppercase tracking-wider text-fg-subtle">
                  Recent conversations
                </div>
                <div className="text-[14.5px] font-medium mt-1 text-fg">Live stream</div>
              </div>
              <button
                type="button"
                className="text-[12px] text-fg-muted hover:text-fg shrink-0 mt-1"
                onClick={() => navigate('/conversations')}
              >
                See all →
              </button>
            </div>
            {recentConversations.length === 0 ? (
              <div className="px-5 py-10 text-center text-[13px] text-fg-subtle">
                No conversations yet.
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {recentConversations.slice(0, 5).map((c) => (
                  <li
                    key={c.id}
                    onClick={() => navigate(`/conversations/${c.id}`)}
                    className="px-5 py-3 hover:bg-bg-sunken cursor-pointer"
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        navigate(`/conversations/${c.id}`);
                      }
                    }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="mono text-[12.5px] text-fg">
                            {visitorShort(c.visitorId)}
                          </span>
                          {c.hasLead && <span className="chip chip-accent">lead</span>}
                          {c.needsHuman && <span className="chip chip-danger">handoff</span>}
                          {c.endedAt && <span className="chip">ended</span>}
                        </div>
                        <div className="text-[12px] text-fg-muted truncate mt-1">
                          {c.lastMessage ?? 'No messages yet'}
                        </div>
                      </div>
                      <div className="text-right mono tnum text-[11.5px] text-fg-subtle shrink-0">
                        {relativeTime(c.startedAt)}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <RecentLeadsCard leads={recentLeads} />

          <div className="cf-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-line">
              <div className="text-[11px] mono uppercase tracking-wider text-fg-subtle">
                Top questions · 7d
              </div>
              <div className="text-[14.5px] font-medium mt-1 text-fg">
                What visitors keep asking
              </div>
            </div>
            <TopQuestions analytics={analytics} />
          </div>
        </section>
      </div>
    </div>
  );
}

interface AttentionItem {
  id: string;
  visitorId: string;
  title: string;
  excerpt: string;
  time: string;
  chip: string;
  chipClass: string;
  railClass: string;
}

function buildAttentionItems(conversations: ConversationItem[]): AttentionItem[] {
  const items: AttentionItem[] = [];
  for (const c of conversations) {
    if (items.length >= 3) break;
    if (c.needsHuman) {
      items.push({
        id: c.id,
        visitorId: c.visitorId,
        title: c.lastMessage?.split('\n')[0]?.slice(0, 80) ?? 'Handoff requested',
        excerpt: c.lastMessage ?? 'Visitor asked to talk to a human.',
        time: `${relativeTime(c.startedAt)} waiting`,
        chip: 'handoff',
        chipClass: 'chip-danger',
        railClass: 'rail-danger',
      });
    } else if (c.hasLead) {
      items.push({
        id: c.id,
        visitorId: c.visitorId,
        title: c.lastMessage?.split('\n')[0]?.slice(0, 80) ?? 'New lead captured',
        excerpt: c.lastMessage ?? 'Lead captured in this conversation.',
        time: relativeTime(c.startedAt),
        chip: 'hot',
        chipClass: 'chip-accent',
        railClass: 'rail-accent',
      });
    }
  }
  return items;
}

function TopQuestions({ analytics }: { analytics: AnalyticsData | undefined }) {
  const navigate = useNavigate();
  const questions = analytics?.popularQuestions ?? [];
  if (questions.length === 0) {
    return (
      <div className="px-5 py-10 text-center text-[13px] text-fg-subtle">
        Not enough data yet.
      </div>
    );
  }
  const max = Math.max(...questions.map((q) => q.count), 1);
  return (
    <ul className="py-1">
      {questions.slice(0, 5).map((q, idx) => {
        const isGap = q.count < 3;
        const trend = isGap ? 'gap' : `×${q.count}`;
        const trendClass = isGap ? 'text-accent-ink' : 'text-fg-muted';
        const fillClass = isGap ? 'bg-accent' : 'bg-fg';
        const handleOpen = () =>
          navigate(`/conversations?search=${encodeURIComponent(q.question)}`);
        return (
          <li
            key={idx}
            className="px-5 py-2.5 hover:bg-bg-sunken cursor-pointer"
            role="button"
            tabIndex={0}
            onClick={handleOpen}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleOpen();
              }
            }}
            title={`Find conversations that asked: ${q.question}`}
          >
            <div className="flex items-center justify-between gap-3 text-[13px]">
              <span className="truncate text-fg">{q.question}</span>
              <span className={`mono tnum text-[12px] shrink-0 ${trendClass}`}>{trend}</span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1 flex-1 bg-bg-sunken rounded-full overflow-hidden">
                <div
                  className={`h-full ${fillClass}`}
                  style={{ width: `${(q.count / max) * 100}%` }}
                />
              </div>
              <span className="mono tnum text-[11px] text-fg-subtle w-8 text-right">{q.count}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function RecentLeadsCard({ leads }: { leads: RecentLead[] }) {
  const navigate = useNavigate();
  return (
    <div className="cf-card overflow-hidden">
      <div className="flex items-start justify-between gap-4 px-5 py-3.5 border-b border-line">
        <div className="min-w-0">
          <div className="text-[11px] mono uppercase tracking-wider text-fg-subtle">
            Recent leads
          </div>
          <div className="text-[14.5px] font-medium mt-1 text-fg">Fresh captures</div>
        </div>
        <button
          type="button"
          className="text-[12px] text-fg-muted hover:text-fg shrink-0 mt-1"
          onClick={() => navigate('/leads')}
        >
          See all →
        </button>
      </div>
      {leads.length === 0 ? (
        <div className="px-5 py-10 text-center text-[13px] text-fg-subtle">
          No leads captured yet.
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {leads.slice(0, 5).map((lead) => {
            const title = lead.name || lead.email || lead.phone || 'Anonymous';
            const target = lead.conversationId
              ? `/conversations/${lead.conversationId}`
              : '/leads';
            return (
              <li
                key={lead.id}
                onClick={() => navigate(target)}
                className="px-5 py-3 hover:bg-bg-sunken cursor-pointer"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate(target);
                  }
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13px] text-fg truncate">{title}</span>
                      {typeof lead.score === 'number' && (
                        <span className={leadScoreChipClass(lead.score)}>
                          {lead.score}
                        </span>
                      )}
                    </div>
                    {lead.email && lead.email !== title ? (
                      <div className="mono text-[11.5px] text-fg-subtle truncate mt-0.5">
                        {lead.email}
                      </div>
                    ) : null}
                    {lead.productInterests.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {lead.productInterests.slice(0, 2).map((p) => (
                          <span key={p} className="chip chip-accent" title={p}>
                            {p}
                          </span>
                        ))}
                        {lead.productInterests.length > 2 && (
                          <span className="chip">
                            +{lead.productInterests.length - 2}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="text-right mono tnum text-[11.5px] text-fg-subtle shrink-0">
                    {relativeTime(lead.createdAt)}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
