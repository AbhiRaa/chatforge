import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  MessageSquare,
  Zap,
  DollarSign,
  Download,
  Clock,
  BarChart3,
} from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  PageHeader,
  Card,
  Table,
  Select,
  Button,
  EmptyState,
  LoadingSkeleton,
  TrendIndicator,
  StatTile,
  StatTileGrid,
} from '../components/ui/index.js';
import {
  formatNumber,
  formatCompactNumber,
  formatRelative,
  formatUsd,
} from '../lib/format.js';
import { estimateTokenCostUsd, TOKEN_COST_PER_M_USD } from '../lib/pricing.js';
import { downloadReport } from '../lib/csv.js';
import { useChartColors } from '../lib/chart-colors.js';

interface UsageRecord {
  id: string;
  tenantId: string;
  date: string;
  totalMessages: number;
  totalTokens: number;
  totalStorage?: number | null;
  createdAt: string;
}

interface UsageData {
  history: UsageRecord[];
  today: {
    messages: number;
    tokens: number;
  };
}

function formatChartDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function UsagePage() {
  const [days, setDays] = useState(30);
  const chartColors = useChartColors();

  const { data, isLoading, isError, error, refetch, dataUpdatedAt } = useQuery<UsageData>({
    queryKey: ['usage', days],
    queryFn: () => api.get('/admin/usage', { params: { days } }).then((r) => r.data),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  if (isLoading) {
    return (
      <div>
        <PageHeader title="Usage" />
        <LoadingSkeleton variant="page" />
      </div>
    );
  }

  if (isError) {
    return (
      <div>
        <PageHeader title="Usage" />
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }

  const history = data?.history ?? [];
  const today = data?.today ?? { messages: 0, tokens: 0 };

  const chartData = [...history]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((record) => ({
      date: formatChartDate(record.date),
      totalMessages: record.totalMessages,
      totalTokens: record.totalTokens,
    }));

  const sortedHistory = [...history].sort((a, b) => b.date.localeCompare(a.date));

  const yesterdayStr = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const yesterday = history.find((r) => r.date.slice(0, 10) === yesterdayStr);
  const yesterdayMessages = yesterday?.totalMessages ?? 0;
  const yesterdayTokens = yesterday?.totalTokens ?? 0;

  const costToday = estimateTokenCostUsd(today.tokens);
  const costYesterday = estimateTokenCostUsd(yesterdayTokens);

  const exportCsv = () => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const rangeStart = new Date(Date.now() - (days - 1) * 86_400_000)
      .toISOString()
      .slice(0, 10);

    const totalMessages = sortedHistory.reduce((s, r) => s + r.totalMessages, 0);
    const totalTokens = sortedHistory.reduce((s, r) => s + r.totalTokens, 0);
    const totalCost = estimateTokenCostUsd(totalTokens);
    const activeDays = sortedHistory.filter((r) => r.totalMessages > 0).length;
    const avgMessagesPerDay = activeDays > 0 ? totalMessages / activeDays : 0;
    const avgTokensPerMessage = totalMessages > 0 ? totalTokens / totalMessages : 0;

    const ascHistory = [...sortedHistory].sort((a, b) => a.date.localeCompare(b.date));

    downloadReport(`chatforge-usage-${days}d-${todayIso}.csv`, {
      title: 'ChatForge Usage Report',
      meta: [
        ['Generated', new Date().toISOString()],
        ['Range', `Last ${days} days`],
        ['From', rangeStart],
        ['To', todayIso],
        ['Pricing', `$${TOKEN_COST_PER_M_USD.toFixed(2)} per 1M tokens (blended estimate)`],
      ],
      sections: [
        {
          title: 'Summary',
          columns: ['Metric', 'Value'],
          rows: [
            ['Messages today', today.messages],
            ['Tokens today', today.tokens],
            ['Est. cost today (USD)', costToday.toFixed(4)],
            ['Total messages (period)', totalMessages],
            ['Total tokens (period)', totalTokens],
            ['Total est. cost (USD, period)', totalCost.toFixed(4)],
            ['Active days', activeDays],
            ['Avg messages per active day', Number(avgMessagesPerDay.toFixed(2))],
            ['Avg tokens per message', Number(avgTokensPerMessage.toFixed(2))],
          ],
        },
        {
          title: 'Daily Breakdown',
          description: 'Per-day messages, tokens, and estimated cost (oldest first)',
          columns: ['Date', 'Messages', 'Tokens', 'Est. Cost (USD)'],
          rows: ascHistory.map((r) => [
            r.date.slice(0, 10),
            r.totalMessages,
            r.totalTokens,
            estimateTokenCostUsd(r.totalTokens).toFixed(4),
          ]),
          totals: ['Total', totalMessages, totalTokens, totalCost.toFixed(4)],
        },
      ],
    });
  };

  const daysSelect = (
    <Select
      value={days}
      onChange={(e) => setDays(Number(e.target.value))}
      className="w-40"
    >
      <option value={7}>Last 7 days</option>
      <option value={14}>Last 14 days</option>
      <option value={30}>Last 30 days</option>
      <option value={90}>Last 90 days</option>
    </Select>
  );

  return (
    <div className="p-6">
      <PageHeader
        title="Usage"
        subtitle="Messages and tokens across your widget"
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              icon={<Download size={14} />}
              disabled={history.length === 0}
              onClick={exportCsv}
            >
              Export CSV
            </Button>
            {daysSelect}
          </div>
        }
      />

      {/* Today's metrics */}
      <StatTileGrid count={3}>
        <StatTile
          icon={<MessageSquare size={18} className="text-indigo-600" />}
          iconBg="bg-indigo-100"
          label="Messages Today"
          value={formatCompactNumber(today.messages)}
          sub={formatNumber(today.messages)}
          trend={<TrendIndicator current={today.messages} previous={yesterdayMessages} />}
        />
        <StatTile
          icon={<Zap size={18} className="text-emerald-600" />}
          iconBg="bg-emerald-100"
          label="Tokens Today"
          value={formatCompactNumber(today.tokens)}
          sub={formatNumber(today.tokens)}
          trend={<TrendIndicator current={today.tokens} previous={yesterdayTokens} />}
        />
        <StatTile
          icon={<DollarSign size={18} className="text-amber-600" />}
          iconBg="bg-amber-100"
          label="Est. Cost Today"
          value={formatUsd(costToday)}
          sub={`≈ $${TOKEN_COST_PER_M_USD.toFixed(2)} per 1M tokens`}
          trend={
            <TrendIndicator
              current={Math.round(costToday * 100)}
              previous={Math.round(costYesterday * 100)}
            />
          }
        />
      </StatTileGrid>

      <p className="text-xs text-gray-500 flex items-center gap-1.5 -mt-3 mb-6">
        <Clock size={12} />
        Updated {formatRelative(dataUpdatedAt)} — today&apos;s numbers refresh every 30s
      </p>

      {/* Usage Over Time Chart */}
      <Card className="mb-6">
        <CardHeader
          icon={<BarChart3 size={20} className="text-indigo-600" />}
          iconBg="bg-indigo-100"
          title="Usage Over Time"
          subtitle="Messages and tokens per day"
        />
        <div className="mt-4">
          {chartData.length === 0 ? (
            <EmptyState
              icon={BarChart3}
              title="No usage in this period"
              description="Usage data appears after visitors interact with your widget."
            />
          ) : (
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: chartColors.axisText }}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: chartColors.axisText }}
                    allowDecimals={false}
                    tickFormatter={(v: number) => formatCompactNumber(v)}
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
                    formatter={(value) => formatNumber(Number(value))}
                  />
                  <Legend wrapperStyle={{ color: chartColors.axisText }} />
                  <Line
                    type="monotone"
                    dataKey="totalMessages"
                    name="Messages"
                    stroke={chartColors.primary}
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="totalTokens"
                    name="Tokens"
                    stroke={chartColors.success}
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </Card>

      {/* Daily Breakdown Table */}
      <Card>
        <CardHeader
          icon={<MessageSquare size={20} className="text-gray-600" />}
          iconBg="bg-gray-100"
          title="Daily Breakdown"
          subtitle="Per-day messages, tokens, and estimated cost"
        />
        <div className="mt-4 rounded-lg border border-gray-200 overflow-hidden">
          <Table>
            <Table.Head>
              <Table.Row>
                <Table.HeaderCell>Date</Table.HeaderCell>
                <Table.HeaderCell>Messages</Table.HeaderCell>
                <Table.HeaderCell>Tokens</Table.HeaderCell>
                <Table.HeaderCell>Est. Cost</Table.HeaderCell>
              </Table.Row>
            </Table.Head>
            <Table.Body>
              {sortedHistory.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-sm text-gray-500">
                    No usage data yet
                  </td>
                </tr>
              ) : (
                sortedHistory.map((record) => (
                  <Table.Row key={record.id}>
                    <Table.Cell className="whitespace-nowrap">
                      {formatChartDate(record.date)}
                    </Table.Cell>
                    <Table.Cell>{formatNumber(record.totalMessages)}</Table.Cell>
                    <Table.Cell>{formatNumber(record.totalTokens)}</Table.Cell>
                    <Table.Cell className="text-gray-600">
                      {formatUsd(estimateTokenCostUsd(record.totalTokens), 4)}
                    </Table.Cell>
                  </Table.Row>
                ))
              )}
            </Table.Body>
          </Table>
        </div>
      </Card>
    </div>
  );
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
