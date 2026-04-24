import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Sparkles } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useChartColors } from '../lib/chart-colors.js';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  LoadingSkeleton,
  SectionHeader,
  KpiCell,
  ProgressBar,
  SegmentedControl,
  useToast,
} from '../components/ui/index.js';
import { UpgradePlanModal } from '../components/modals/UpgradePlanModal.js';
import {
  formatNumber,
  formatCompactNumber,
  formatUsd,
  formatRelative,
} from '../lib/format.js';
import {
  calculateCost,
  OPENAI_RATES,
  DEFAULT_MODEL,
} from '../lib/pricing.js';
import { downloadReport } from '../lib/csv.js';

// Date (UTC) from which inputTokens/outputTokens are captured from the LLM
// provider's usage metadata. Before this, totalTokens was an output-length
// heuristic, so rows pre-cutover render with 0/0 split and a UI note.
const TOKEN_SPLIT_CUTOVER = '2026-04-23';

interface UsageRecord {
  id: string;
  tenantId: string;
  date: string;
  totalMessages: number;
  totalTokens: number;
  inputTokens?: number;
  outputTokens?: number;
  totalStorage?: number | null;
  apiCalls?: number;
  createdAt: string;
}

interface UsageData {
  history: UsageRecord[];
  today: {
    messages: number;
    tokens: number;
    inputTokens?: number;
    outputTokens?: number;
    apiCalls?: number;
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

type RangeId = '7d' | '30d' | '90d';
const RANGES: ReadonlyArray<{ id: RangeId; label: string; days: number }> = [
  { id: '7d', label: '7d', days: 7 },
  { id: '30d', label: '30d', days: 30 },
  { id: '90d', label: '90d', days: 90 },
];

const CYCLE_CAP_USD = 500;
const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function formatShortDate(dateStr: string): string {
  const d = new Date(dateStr);
  return `${MONTH_NAMES[d.getMonth()]} ${d.getDate()}`;
}

function cycleRange(): { startLabel: string; endLabel: string; elapsedDays: number; totalDays: number } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const elapsedDays = Math.max(1, Math.ceil((now.getTime() - start.getTime()) / 86_400_000));
  const totalDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86_400_000) + 1);
  return {
    startLabel: `${MONTH_NAMES[start.getMonth()]} ${start.getDate()}`,
    endLabel: `${MONTH_NAMES[end.getMonth()]} ${end.getDate()}`,
    elapsedDays,
    totalDays,
  };
}

export function UsagePage() {
  const [range, setRange] = useState<RangeId>('30d');
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const { toast } = useToast();
  const chartColors = useChartColors();
  const days = RANGES.find((r) => r.id === range)?.days ?? 30;

  const { data, isLoading, isError, error, refetch, dataUpdatedAt } = useQuery<UsageData>({
    queryKey: ['usage', days],
    queryFn: () => api.get('/admin/usage', { params: { days } }).then((r) => r.data),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  const history = data?.history ?? [];
  const today = data?.today ?? { messages: 0, tokens: 0 };

  const sortedAsc = useMemo(
    () => [...history].sort((a, b) => a.date.localeCompare(b.date)),
    [history],
  );
  const sortedDesc = useMemo(
    () => [...history].sort((a, b) => b.date.localeCompare(a.date)),
    [history],
  );

  // Real input/output split comes from TenantUsage.inputTokens /
  // outputTokens (captured from the LLM provider's usage metadata since
  // 2026-04-23). Rows dated before the cutover have 0/0 split but a real
  // totalTokens heuristic — for those rows we route totalTokens into the
  // "outputTokens" line so the chart still shows movement pre-cutover, and
  // the caption above explains what changed. Recharts reads the three
  // numeric fields: `inputTokens`, `outputTokens`, `tokens` (tooltip).
  const tokenBars = useMemo(() => {
    if (sortedAsc.length === 0) return [];
    return sortedAsc.slice(-30).map((record) => {
      const input = record.inputTokens ?? 0;
      const output = record.outputTokens ?? 0;
      const hasSplit = input + output > 0;
      return {
        date: record.date,
        tokens: record.totalTokens,
        inputTokens: input,
        outputTokens: hasSplit ? output : record.totalTokens,
      };
    });
  }, [sortedAsc]);

  const spansCutover = useMemo(
    () => sortedAsc.some((r) => r.date.slice(0, 10) < TOKEN_SPLIT_CUTOVER),
    [sortedAsc],
  );

  if (isLoading) {
    return (
      <div className="cf-page">
        <SectionHeader kicker="Billing" title="Usage" />
        <div className="px-8 py-6">
          <LoadingSkeleton variant="page" />
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="cf-page">
        <SectionHeader kicker="Billing" title="Usage" />
        <div className="px-8 py-6">
          <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
        </div>
      </div>
    );
  }

  const totalTokens = sortedAsc.reduce((s, r) => s + r.totalTokens, 0) + today.tokens;
  const totalMessages = sortedAsc.reduce((s, r) => s + r.totalMessages, 0) + today.messages;
  const totalApiCalls =
    sortedAsc.reduce((s, r) => s + (r.apiCalls ?? 0), 0) + (today.apiCalls ?? 0);
  // Storage is a point-in-time reading — use the latest row's value. Fall
  // back to 0 if no rows exist yet (the /admin/usage GET handler populates
  // today's row lazily on dashboard load, so this is a cold-start-only
  // case).
  const latestStorage = sortedDesc[0]?.totalStorage ?? 0;
  const totalInputTokens =
    sortedAsc.reduce((s, r) => s + (r.inputTokens ?? 0), 0) + (today.inputTokens ?? 0);
  const totalOutputTokens =
    sortedAsc.reduce((s, r) => s + (r.outputTokens ?? 0), 0) + (today.outputTokens ?? 0);
  const spendToDate = calculateCost({
    inputTokens: totalInputTokens,
    outputTokens: totalOutputTokens,
    totalTokens,
  });

  const cycle = cycleRange();
  const projected = (spendToDate / cycle.elapsedDays) * cycle.totalDays;
  const cyclePct = Math.min(100, Math.round((spendToDate / CYCLE_CAP_USD) * 100));

  const avgMessages = sortedAsc.length > 0 ? totalMessages / sortedAsc.length : 0;

  const dailyRows = sortedDesc.slice(0, 14);

  const exportCsv = () => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const rangeStart = new Date(Date.now() - (days - 1) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const rates = OPENAI_RATES[DEFAULT_MODEL]!;
    downloadReport(`chatforge-usage-${days}d-${todayIso}.csv`, {
      title: 'ChatForge Usage Report',
      meta: [
        ['Generated', new Date().toISOString()],
        ['Range', `Last ${days} days`],
        ['From', rangeStart],
        ['To', todayIso],
        [
          'Pricing',
          `${DEFAULT_MODEL}: $${rates.input.toFixed(2)}/M input · $${rates.output.toFixed(2)}/M output`,
        ],
      ],
      sections: [
        {
          title: 'Daily Breakdown',
          columns: ['Date', 'Messages', 'Input tokens', 'Output tokens', 'Total tokens', 'Est. Cost (USD)'],
          rows: sortedAsc.map((r) => [
            r.date.slice(0, 10),
            r.totalMessages,
            r.inputTokens ?? 0,
            r.outputTokens ?? 0,
            r.totalTokens,
            calculateCost({
              inputTokens: r.inputTokens ?? 0,
              outputTokens: r.outputTokens ?? 0,
              totalTokens: r.totalTokens,
            }).toFixed(4),
          ]),
        },
      ],
    });
  };

  return (
    <div className="cf-page">
      <SectionHeader
        kicker="Billing"
        title="Usage"
        subtitle="Tokens, messages, and spend — this billing cycle"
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
              disabled={history.length === 0}
              onClick={exportCsv}
            >
              <Download size={14} /> Export
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setUpgradeOpen(true)}
            >
              <Sparkles size={14} /> Upgrade
            </button>
          </>
        }
      />

      <div className="px-8 py-6 space-y-6">
        {/* Current cycle */}
        <section className="cf-card p-5">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <div className="lbl">
                Current cycle · {cycle.startLabel} – {cycle.endLabel}
              </div>
              <div className="text-[28px] font-semibold tracking-tight mono tnum mt-1 text-fg">
                ${spendToDate.toFixed(2).split('.')[0]}.
                <span className="text-[18px] text-fg-subtle">
                  {spendToDate.toFixed(2).split('.')[1] ?? '00'}
                </span>
              </div>
              <div className="text-[12.5px] text-fg-muted">
                projected · {formatUsd(projected)} by cycle end
              </div>
            </div>
            <div className="w-full max-w-[400px]">
              <div className="flex items-center justify-between text-[11.5px] text-fg-subtle mb-1">
                <span>$0</span>
                <span>plan limit · {formatUsd(CYCLE_CAP_USD)}</span>
              </div>
              <ProgressBar value={cyclePct} height={10} />
              <div className="text-[11.5px] text-fg-subtle mt-1">
                {cyclePct}% used · {cycle.elapsedDays} of {cycle.totalDays} days
              </div>
              <div className="flex gap-3 mt-2 text-[11.5px] text-fg-subtle">
                <LegendDot color="var(--success)" label="on-track" />
                <LegendDot color="var(--warning)" label="warning zone" />
                <LegendDot color="var(--danger)" label="over" />
              </div>
            </div>
          </div>
        </section>

        {/* KPI strip */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <KpiCell
            kicker="Messages"
            value={formatCompactNumber(totalMessages)}
            sub={`${formatNumber(Math.round(avgMessages))} / day avg`}
          />
          <KpiCell
            kicker="Tokens"
            value={formatCompactNumber(totalTokens)}
            sub={`${formatNumber(totalTokens)} total`}
          />
          <KpiCell
            kicker="Storage"
            value={formatBytes(latestStorage)}
            sub="Knowledge docs on disk"
          />
          <KpiCell
            kicker="API calls"
            value={formatCompactNumber(totalApiCalls)}
            sub={`${formatNumber(totalApiCalls)} total`}
          />
        </section>

        {/* Tokens per day chart */}
        <section className="cf-card p-5">
          <div className="flex items-start justify-between mb-2 gap-3">
            <div>
              <div className="lbl">Tokens per day</div>
              <div className="text-[14.5px] font-medium mt-0.5">
                Total tokens · {Math.min(30, tokenBars.length)} days
              </div>
              {spansCutover && (
                <div className="text-[11px] text-fg-subtle mt-0.5 italic">
                  Token tracking improved 23 Apr 2026 — values before this date
                  reflect output-length estimates only.
                </div>
              )}
            </div>
            <div className="flex items-center gap-3 text-[11.5px] text-fg-muted">
              <span className="flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-sm"
                  style={{ background: 'var(--fg)' }}
                />
                input
              </span>
              <span className="flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-sm"
                  style={{ background: 'var(--accent)' }}
                />
                output
              </span>
            </div>
          </div>
          {tokenBars.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-fg-subtle">
              No usage in this period.
            </div>
          ) : (
            <>
              {/* Recharts line chart — two lines (input + output tokens)
                  matching the legend colors (var(--fg) + var(--accent)). */}
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={tokenBars}
                    margin={{ top: 6, right: 6, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      vertical={false}
                      stroke={chartColors.grid}
                      strokeDasharray="2 3"
                    />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 10, fill: chartColors.axisText }}
                      tickFormatter={(v: string) => formatShortDate(v)}
                      axisLine={false}
                      tickLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      tick={{ fontSize: 10, fill: chartColors.axisText }}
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
                      labelFormatter={(v) =>
                        typeof v === 'string' ? formatShortDate(v) : String(v)
                      }
                      formatter={(value, name) => [
                        formatNumber(Number(value)),
                        name === 'inputTokens' ? 'Input' : 'Output',
                      ]}
                    />
                    <Line
                      type="monotone"
                      dataKey="inputTokens"
                      stroke="var(--fg)"
                      strokeWidth={1.75}
                      dot={false}
                      activeDot={{ r: 3 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="outputTokens"
                      stroke="var(--accent)"
                      strokeWidth={1.75}
                      dot={false}
                      activeDot={{ r: 3 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </section>

        {/* Daily breakdown */}
        <section className="cf-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
            <div>
              <div className="lbl">Daily breakdown</div>
              <div className="text-[14.5px] font-medium mt-0.5">Last 14 days</div>
            </div>
            <span className="text-[11.5px] mono text-fg-subtle">
              Refreshed {formatRelative(dataUpdatedAt)}
            </span>
          </div>
          <table className="w-full text-[13px]">
            <thead className="bg-bg-sunken">
              <tr className="text-[10.5px] mono uppercase tracking-wider text-fg-subtle">
                <th className="text-left font-normal px-5 py-2.5">Date</th>
                <th className="text-right font-normal py-2.5">Messages</th>
                <th className="text-right font-normal py-2.5">Input tokens</th>
                <th className="text-right font-normal py-2.5">Output tokens</th>
                <th className="text-right font-normal py-2.5">Est. cost</th>
                <th className="text-right font-normal px-5 py-2.5">% vs avg</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {dailyRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-5 py-10 text-center text-[13px] text-fg-subtle"
                  >
                    No usage data yet.
                  </td>
                </tr>
              ) : (
                dailyRows.map((record) => {
                  const input = record.inputTokens ?? 0;
                  const output = record.outputTokens ?? 0;
                  const cost = calculateCost({
                    inputTokens: input,
                    outputTokens: output,
                    totalTokens: record.totalTokens,
                  });
                  const splitMissing = input + output === 0 && record.totalTokens > 0;
                  const vsAvgPct =
                    avgMessages > 0
                      ? Math.round(
                          ((record.totalMessages - avgMessages) / avgMessages) * 100,
                        )
                      : 0;
                  const vsAvgColor =
                    vsAvgPct > 0
                      ? 'text-[color:var(--success)]'
                      : vsAvgPct < 0
                        ? 'text-[color:var(--danger)]'
                        : 'text-fg-subtle';
                  return (
                    <tr key={record.id} className="hover:bg-bg-sunken">
                      <td className="px-5 py-2.5 mono text-fg">
                        {formatShortDate(record.date)}
                      </td>
                      <td className="py-2.5 text-right mono tnum text-fg">
                        {formatNumber(record.totalMessages)}
                      </td>
                      <td className="py-2.5 text-right mono tnum text-fg-muted">
                        {splitMissing ? '—' : formatNumber(input)}
                      </td>
                      <td className="py-2.5 text-right mono tnum text-fg-muted">
                        {splitMissing ? '—' : formatNumber(output)}
                      </td>
                      <td className="py-2.5 text-right mono tnum text-fg">
                        {formatUsd(cost, 4)}
                      </td>
                      <td
                        className={`px-5 py-2.5 text-right mono tnum ${vsAvgColor}`.trim()}
                      >
                        {vsAvgPct > 0 ? `+${vsAvgPct}` : vsAvgPct}%
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </section>
      </div>

      <UpgradePlanModal
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        currentPlan="starter"
        onSelect={(planId) => {
          toast.success(`Plan change to ${planId} queued — billing integration coming soon.`);
          setUpgradeOpen(false);
        }}
      />
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="w-2 h-2 rounded-full" style={{ background: color }} />
      <span>{label}</span>
    </span>
  );
}
