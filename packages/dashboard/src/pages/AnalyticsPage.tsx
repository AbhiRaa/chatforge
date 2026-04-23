import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  LoadingSkeleton,
  SectionHeader,
  KpiCell,
  SegmentedControl,
  ProgressBar,
} from '../components/ui/index.js';
import { ExportConversationsModal } from '../components/modals/ExportConversationsModal.js';
import { formatNumber, formatCompactNumber } from '../lib/format.js';
import { downloadReport } from '../lib/csv.js';
import { useChartColors } from '../lib/chart-colors.js';

interface AnalyticsData {
  chatsOverTime: Array<{ date: string; count: number }>;
  popularQuestions: Array<{ question: string; count: number }>;
  busiestHours: Array<{ hour: number; count: number }>;
}

interface DeltaWindow {
  today: number;
  yesterday: number;
  deltaPercent: number | null;
  sparkline: number[];
}

interface SessionDurationStats {
  avgSessionSec: number;
  medianSessionSec: number;
  count: number;
}

interface FeedbackStats {
  positive: number;
  negative: number;
  total: number;
  positiveRate: number | null;
}

interface FunnelStage {
  name: string;
  label: string;
  count: number;
  conversionFromPrevious: number | null;
}

interface FunnelStats {
  stages: FunnelStage[];
}

interface DeflectionStats {
  rate: number | null;
  deltaPercent: number | null;
  totalConversations: number;
  deflectedConversations: number;
}

interface AnalyticsDeltas {
  timezone: string;
  conversations: DeltaWindow;
  leads: DeltaWindow;
  handoffs: DeltaWindow;
  sessionDuration: SessionDurationStats;
  feedback: FeedbackStats;
  funnel: FunnelStats;
  deflection: DeflectionStats;
}

type RangeId = '7d' | '30d' | '90d';
const RANGES: ReadonlyArray<{ id: RangeId; label: string; days: number }> = [
  { id: '7d', label: '7d', days: 7 },
  { id: '30d', label: '30d', days: 30 },
  { id: '90d', label: '90d', days: 90 },
];

export function AnalyticsPage() {
  const [range, setRange] = useState<RangeId>('30d');
  const [exportOpen, setExportOpen] = useState(false);
  const days = RANGES.find((r) => r.id === range)?.days ?? 30;
  const chartColors = useChartColors();

  const { data, isLoading, isError, error, refetch } = useQuery<AnalyticsData>({
    queryKey: ['analytics', days],
    queryFn: () => api.get('/admin/analytics', { params: { days } }).then((r) => r.data),
    refetchOnWindowFocus: true,
  });

  const { data: deltas } = useQuery<AnalyticsDeltas>({
    queryKey: ['analytics-deltas'],
    queryFn: () => api.get('/admin/analytics/deltas').then((r) => r.data),
    refetchOnWindowFocus: true,
  });

  if (isLoading) {
    return (
      <div className="cf-page">
        <SectionHeader kicker="Observe" title="Analytics" />
        <div className="px-8 py-6">
          <LoadingSkeleton variant="page" />
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="cf-page">
        <SectionHeader kicker="Observe" title="Analytics" />
        <div className="px-8 py-6">
          <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
        </div>
      </div>
    );
  }

  const chatsOverTime = data?.chatsOverTime ?? [];
  const popularQuestions = data?.popularQuestions ?? [];
  const busiestHours = data?.busiestHours ?? [];

  const totalChats = chatsOverTime.reduce((sum, d) => sum + d.count, 0);
  const activeDays = chatsOverTime.filter((d) => d.count > 0).length;
  const avgPerDay = activeDays > 0 ? Math.round(totalChats / activeDays) : 0;
  const peakHour = busiestHours.reduce<{ hour: number; count: number } | null>(
    (best, h) => (best === null || h.count > best.count ? h : best),
    null,
  );
  const topKeywords = popularQuestions.slice(0, 8);
  const maxKeywordCount = topKeywords[0]?.count ?? 1;

  // Today/yesterday deltas come from /admin/analytics/deltas, which is
  // tenant-timezone aware.
  const conversationsDelta = deltas?.conversations ?? null;
  const leadsDelta = deltas?.leads ?? null;
  const sessionStats = deltas?.sessionDuration ?? null;
  const feedbackStats = deltas?.feedback ?? null;
  const funnelStats = deltas?.funnel ?? null;
  const deflectionStats = deltas?.deflection ?? null;

  const hasAnyData =
    chatsOverTime.length > 0 ||
    popularQuestions.length > 0 ||
    busiestHours.some((h) => h.count > 0);

  const exportCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    const rangeStart = new Date(Date.now() - (days - 1) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const totalKeywordMentions = popularQuestions.reduce((s, q) => s + q.count, 0);

    downloadReport(`chatforge-analytics-${days}d-${today}.csv`, {
      title: 'ChatForge Analytics Report',
      meta: [
        ['Generated', new Date().toISOString()],
        ['Range', `Last ${days} days`],
        ['From', rangeStart],
        ['To', today],
      ],
      sections: [
        {
          title: 'Summary',
          columns: ['Metric', 'Value'],
          rows: [
            ['Total chats', totalChats],
            ['Active days', activeDays],
            ['Avg chats per active day', avgPerDay],
            [
              'Peak hour',
              peakHour && peakHour.count > 0
                ? `${peakHour.hour.toString().padStart(2, '0')}:00 (${peakHour.count} chats)`
                : '—',
            ],
            ['Tracked keywords', popularQuestions.length],
            ['Total keyword mentions', totalKeywordMentions],
          ],
        },
        {
          title: 'Daily Chats',
          columns: ['Date', 'Chats'],
          rows: chatsOverTime.map((d) => [d.date, d.count]),
          totals: ['Total', totalChats],
        },
        {
          title: 'Hourly Distribution',
          columns: ['Hour', 'Chats'],
          rows: busiestHours.map((h) => [
            `${h.hour.toString().padStart(2, '0')}:00`,
            h.count,
          ]),
        },
        {
          title: 'Popular Keywords',
          columns: ['Keyword', 'Mentions'],
          rows: popularQuestions.map((q) => [q.question, q.count]),
        },
      ],
    });
  };

  return (
    <div className="cf-page">
      <SectionHeader
        kicker="Observe"
        title="Analytics"
        subtitle={`Behavior, content, and outcomes — last ${days} days`}
        actions={
          <>
            <SegmentedControl
              options={RANGES.map((r) => ({ id: r.id, label: r.label }))}
              value={range}
              onChange={setRange}
            />
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!hasAnyData}
              onClick={() => setExportOpen(true)}
            >
              <Download size={14} /> Export CSV
            </button>
          </>
        }
      />

      <div className="px-8 py-6 space-y-6">
        {/* KPI strip */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <KpiCell
            kicker="Total chats"
            value={formatNumber(totalChats)}
            sub={
              conversationsDelta ? (
                <DeltaBadge delta={conversationsDelta} metric="chats" />
              ) : (
                <span className="text-[11px] text-fg-subtle">loading…</span>
              )
            }
          />
          <KpiCell
            kicker="Leads"
            value={
              leadsDelta ? formatNumber(leadsDelta.today) : formatNumber(0)
            }
            sub={
              leadsDelta ? (
                <DeltaBadge delta={leadsDelta} metric="leads" />
              ) : (
                <span className="text-[11px] text-fg-subtle">today vs yesterday</span>
              )
            }
          />
          <KpiCell
            kicker="Avg session"
            value={
              sessionStats && sessionStats.count > 0 ? (
                formatDuration(sessionStats.avgSessionSec)
              ) : (
                <span className="text-fg-subtle">—</span>
              )
            }
            sub={
              sessionStats && sessionStats.count > 0 ? (
                <span className="mono text-[11px] text-fg-subtle">
                  P50 {formatDuration(sessionStats.medianSessionSec)} ·{' '}
                  {formatNumber(sessionStats.count)} closed
                </span>
              ) : (
                <span className="text-[11px] text-fg-subtle">
                  no closed sessions in 7d
                </span>
              )
            }
          />
          <KpiCell
            kicker="Deflection rate"
            value={
              deflectionStats && deflectionStats.rate !== null ? (
                <span
                  title={`${formatNumber(deflectionStats.deflectedConversations)} of ${formatNumber(deflectionStats.totalConversations)} conversations resolved without handoff`}
                >{`${Math.round(deflectionStats.rate * 100)}%`}</span>
              ) : (
                <span className="text-fg-subtle">—</span>
              )
            }
            sub={
              deflectionStats && deflectionStats.rate !== null ? (
                <DeflectionDeltaBadge deltaPercent={deflectionStats.deltaPercent} />
              ) : (
                <span className="text-[11px] text-fg-subtle">
                  no conversations in 7d
                </span>
              )
            }
          />
        </section>

        {/* Main chart */}
        <section className="cf-card p-5">
          <div className="flex items-start justify-between mb-3">
            <div>
              <div className="lbl">Chats over time</div>
              <div className="text-[14.5px] font-medium mt-0.5">
                Daily volume · {days} days
              </div>
            </div>
          </div>
          {chatsOverTime.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-fg-subtle">
              No conversations in this period.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chatsOverTime}>
                  <defs>
                    <linearGradient id="analyticsFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--fg)" stopOpacity={0.12} />
                      <stop offset="100%" stopColor="var(--fg)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    vertical={false}
                    stroke={chartColors.grid}
                    strokeDasharray="2 3"
                  />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: chartColors.axisText }}
                    tickFormatter={(v: string) => v.slice(5)}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: chartColors.axisText }}
                    allowDecimals={false}
                    tickFormatter={(v: number) => formatCompactNumber(v)}
                    axisLine={false}
                    tickLine={false}
                    width={40}
                  />
                  <Tooltip
                    contentStyle={{
                      fontSize: 12,
                      borderRadius: 8,
                      border: `1px solid ${chartColors.tooltipBorder}`,
                      background: chartColors.tooltipBg,
                      color: chartColors.tooltipText,
                    }}
                    labelStyle={{ color: chartColors.tooltipText }}
                    itemStyle={{ color: chartColors.tooltipText }}
                    formatter={(value) => [formatNumber(Number(value)), 'Chats']}
                  />
                  <Area
                    type="monotone"
                    dataKey="count"
                    stroke="var(--fg)"
                    strokeWidth={1.5}
                    fill="url(#analyticsFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Busiest hours + top keywords */}
        <section className="grid grid-cols-12 gap-6">
          <div className="col-span-12 lg:col-span-7 cf-card p-5">
            <div className="lbl mb-3">Busiest hours · local</div>
            <BusiestHoursChart busiestHours={busiestHours} />
          </div>
          <div className="col-span-12 lg:col-span-5 cf-card p-5">
            <div className="lbl mb-3">Top keywords</div>
            {topKeywords.length === 0 ? (
              <p className="text-[13px] text-fg-subtle py-4">
                Keywords appear after the daily aggregation job runs.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {topKeywords.map((kw) => (
                  <li key={kw.question} className="flex items-center gap-3">
                    <span className="text-[13px] text-fg w-24 truncate">{kw.question}</span>
                    <div className="flex-1">
                      <ProgressBar
                        value={Math.round((kw.count / maxKeywordCount) * 100)}
                        height={6}
                      />
                    </div>
                    <span className="mono tnum text-[11.5px] text-fg-subtle w-10 text-right">
                      {formatNumber(kw.count)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Conversion funnel + answer quality */}
        <section className="grid grid-cols-12 gap-6">
          <div className="col-span-12 lg:col-span-6 cf-card p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="lbl">Conversion funnel · 7d</span>
            </div>
            <ConversionFunnel funnel={funnelStats} />
          </div>
          <div className="col-span-12 lg:col-span-6 cf-card p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="lbl">Answer quality</span>
            </div>
            <AnswerQualityPanel feedback={feedbackStats} />
          </div>
        </section>
      </div>

      <ExportConversationsModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        estimatedCount={totalChats}
        onSubmit={() => {
          exportCsv();
          setExportOpen(false);
        }}
      />
    </div>
  );
}

function BusiestHoursChart({
  busiestHours,
}: {
  busiestHours: Array<{ hour: number; count: number }>;
}) {
  const chartColors = useChartColors();

  // Pad to a full 24-bucket series so the X axis always spans 00–23, even
  // for a fresh tenant with sparse activity.
  const bars = useMemo(() => {
    const byHour = new Map<number, number>();
    busiestHours.forEach((h) => byHour.set(h.hour, h.count));
    return Array.from({ length: 24 }, (_, h) => ({
      hour: h,
      label: h.toString().padStart(2, '0'),
      count: byHour.get(h) ?? 0,
    }));
  }, [busiestHours]);

  const hasActivity = bars.some((b) => b.count > 0);
  if (!hasActivity) {
    // Match the "Chats over time" AreaChart empty state above — same
    // `py-8 text-center text-[13px] text-fg-subtle` idiom for consistency.
    return (
      <div className="py-8 text-center text-[13px] text-fg-subtle">
        No activity in this period.
      </div>
    );
  }

  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={bars} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
          <CartesianGrid
            vertical={false}
            stroke={chartColors.grid}
            strokeDasharray="2 3"
          />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: chartColors.axisText }}
            interval={2}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 11, fill: chartColors.axisText }}
            allowDecimals={false}
            tickFormatter={(v: number) => formatCompactNumber(v)}
            axisLine={false}
            tickLine={false}
            width={40}
          />
          <Tooltip
            cursor={{ fill: 'var(--bg-sunken)' }}
            contentStyle={{
              fontSize: 12,
              borderRadius: 8,
              border: `1px solid ${chartColors.tooltipBorder}`,
              background: chartColors.tooltipBg,
              color: chartColors.tooltipText,
            }}
            labelStyle={{ color: chartColors.tooltipText }}
            itemStyle={{ color: chartColors.tooltipText }}
            labelFormatter={(label) => `${String(label)}:00`}
            formatter={(value) => [formatNumber(Number(value)), 'Chats']}
          />
          <Bar dataKey="count" fill="var(--fg)" radius={[2, 2, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// Stage-name → bar color. Progresses from neutral-gray (awareness) through
// warming tones (interest, commitment) to success-green (the win). Keyed on
// stage.name rather than array index so future reorderings don't silently
// repaint the funnel. Unknown names fall back to `bg-fg`.
const FUNNEL_STAGE_FILL: Record<string, string> = {
  visited: 'bg-fg-muted',
  engaged: 'bg-warning',
  captured: 'bg-accent',
  converted: 'bg-success',
};

function ConversionFunnel({ funnel }: { funnel: FunnelStats | null }) {
  const stages = funnel?.stages ?? [];

  if (stages.length === 0 || stages.every((s) => s.count === 0)) {
    return (
      <div className="py-6 text-center">
        <div className="text-[13px] text-fg-subtle">No funnel data yet</div>
        <div className="text-[11.5px] text-fg-subtle mt-1">
          Stages populate once visitors engage and leads flow through
        </div>
      </div>
    );
  }

  // Anchor the bar widths to the largest stage so drop-off is visible.
  // Usually that's Visited (top of funnel), but pre-deploy tenants whose
  // widget hasn't started emitting visit beacons yet see Visited=0 while
  // downstream stages have real counts — anchoring to stages[0] then makes
  // the `|| 1` fallback stretch every downstream bar to 100%. Using the
  // max across stages keeps the visual honest in both states.
  const top = Math.max(...stages.map((s) => s.count), 1);

  return (
    <div className="space-y-3">
      {stages.map((s) => {
        const widthPct = Math.round((s.count / top) * 100);
        const convPct =
          s.conversionFromPrevious !== null
            ? Math.round(s.conversionFromPrevious * 100)
            : null;
        const fillClass = FUNNEL_STAGE_FILL[s.name] ?? 'bg-fg';
        return (
          <div key={s.name}>
            <div className="flex justify-between text-[12.5px] mb-1">
              <span className="text-fg">{s.label}</span>
              <span className="mono tnum text-fg-subtle">
                {formatNumber(s.count)}
                {convPct !== null ? ` · ${convPct}%` : ''}
              </span>
            </div>
            <ProgressBar value={widthPct} height={8} fillClass={fillClass} />
          </div>
        );
      })}
    </div>
  );
}

function AnswerQualityPanel({ feedback }: { feedback: FeedbackStats | null }) {
  if (!feedback || feedback.total === 0) {
    return (
      <div className="py-6 text-center">
        <div className="text-[13px] text-fg-subtle">No feedback yet</div>
        <div className="text-[11.5px] text-fg-subtle mt-1">
          Visitors can rate responses once they arrive
        </div>
      </div>
    );
  }

  const positivePct = Math.round((feedback.positiveRate ?? 0) * 100);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="cf-card p-3 text-center">
          <div
            className="mono tnum text-[22px] font-medium"
            style={{ color: 'var(--success)' }}
          >
            {positivePct}%
          </div>
          <div className="text-[11px] text-fg-subtle">positive rate</div>
        </div>
        <div className="cf-card p-3 text-center">
          <div className="mono tnum text-[22px] font-medium">
            {formatNumber(feedback.total)}
          </div>
          <div className="text-[11px] text-fg-subtle">total feedback</div>
        </div>
      </div>
      <div>
        <div className="lbl mb-1">Feedback · 7d</div>
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <div className="text-[11px] text-fg-subtle">positive</div>
            <div className="mono tnum text-[22px] text-[color:var(--success)]">
              {formatNumber(feedback.positive)}
            </div>
          </div>
          <div className="flex-1">
            <div className="text-[11px] text-fg-subtle">negative</div>
            <div className="mono tnum text-[22px] text-[color:var(--danger)]">
              {formatNumber(feedback.negative)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function DeltaBadge({
  delta,
  metric,
}: {
  delta: DeltaWindow;
  metric: string;
}) {
  // Server sends `deltaPercent: null` when yesterday was zero but today is
  // not — a technically-infinite percentage. Render as "new" badge instead.
  if (delta.deltaPercent === null) {
    return (
      <span className="mono text-[11px] text-[color:var(--success)]">
        new {metric} today
      </span>
    );
  }
  if (delta.deltaPercent === 0 && delta.today === 0 && delta.yesterday === 0) {
    return (
      <span className="mono text-[11px] text-fg-subtle">
        no activity · 48h
      </span>
    );
  }
  const pct = delta.deltaPercent;
  const positive = pct > 0;
  const neutral = pct === 0;
  const colorClass = neutral
    ? 'text-fg-subtle'
    : positive
      ? 'text-[color:var(--success)]'
      : 'text-[color:var(--danger)]';
  const sign = positive ? '+' : pct < 0 ? '' : '';
  return (
    <span className={`mono text-[11px] ${colorClass}`.trim()}>
      {sign}
      {pct}% vs yesterday
    </span>
  );
}

function DeflectionDeltaBadge({ deltaPercent }: { deltaPercent: number | null }) {
  // `deltaPercent` is a percentage-point delta of today's rate vs yesterday's,
  // not a percent-change — so the suffix is "pts", not "%".
  if (deltaPercent === null) {
    return <span className="mono text-[11px] text-fg-subtle">vs yesterday</span>;
  }
  if (deltaPercent === 0) {
    return <span className="mono text-[11px] text-fg-subtle">flat vs yesterday</span>;
  }
  const positive = deltaPercent > 0;
  const colorClass = positive
    ? 'text-[color:var(--success)]'
    : 'text-[color:var(--danger)]';
  const sign = positive ? '+' : '';
  return (
    <span className={`mono text-[11px] ${colorClass}`.trim()}>
      {sign}
      {deltaPercent} pts vs yesterday
    </span>
  );
}

function formatDuration(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}m ${s.toString().padStart(2, '0')}s`;
}
