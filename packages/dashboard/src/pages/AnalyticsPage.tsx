import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Clock, Hash, Download } from 'lucide-react';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { api } from '../api/client.js';
import {
  PageHeader,
  Card,
  Select,
  Button,
  EmptyState,
  LoadingSkeleton,
} from '../components/ui/index.js';
import { formatNumber, formatCompactNumber } from '../lib/format.js';
import { downloadReport } from '../lib/csv.js';
import { useChartColors } from '../lib/chart-colors.js';

interface AnalyticsData {
  chatsOverTime: Array<{ date: string; count: number }>;
  popularQuestions: Array<{ word: string; count: number }>;
  busiestHours: Array<{ hour: number; count: number }>;
}

export function AnalyticsPage() {
  const [days, setDays] = useState(30);
  const chartColors = useChartColors();

  const { data, isLoading, isError, error, refetch } = useQuery<AnalyticsData>({
    queryKey: ['analytics', days],
    queryFn: () => api.get('/admin/analytics', { params: { days } }).then((r) => r.data),
    refetchOnWindowFocus: true,
  });

  if (isLoading) {
    return <LoadingSkeleton variant="page" />;
  }

  if (isError) {
    return (
      <div>
        <PageHeader title="Analytics" />
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }

  const chatsOverTime = data?.chatsOverTime ?? [];
  const popularQuestions = data?.popularQuestions ?? [];
  const busiestHours = data?.busiestHours ?? [];

  const hourLabels = busiestHours.map((h) => ({
    ...h,
    label: `${h.hour.toString().padStart(2, '0')}:00`,
  }));

  const totalChats = chatsOverTime.reduce((sum, d) => sum + d.count, 0);
  const hasAnyData =
    chatsOverTime.length > 0 || popularQuestions.length > 0 || busiestHours.some((h) => h.count > 0);

  const exportCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    const rangeStart = new Date(Date.now() - (days - 1) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const activeDays = chatsOverTime.filter((d) => d.count > 0).length;
    const avgPerDay = activeDays > 0 ? totalChats / activeDays : 0;
    const peakHour = busiestHours.reduce<{ hour: number; count: number } | null>(
      (best, h) => (best === null || h.count > best.count ? h : best),
      null,
    );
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
            ['Avg chats per active day', Number(avgPerDay.toFixed(2))],
            [
              'Peak hour',
              peakHour && peakHour.count > 0
                ? `${peakHour.hour.toString().padStart(2, '0')}:00 (${peakHour.count} chats)`
                : '—',
            ],
            ['Tracked keywords (last 7 days)', popularQuestions.length],
            ['Total keyword mentions', totalKeywordMentions],
          ],
        },
        {
          title: 'Daily Chats',
          description: `Conversations started per day (${days}-day window)`,
          columns: ['Date', 'Chats'],
          rows: chatsOverTime.map((d) => [d.date, d.count]),
          totals: ['Total', totalChats],
        },
        {
          title: 'Hourly Distribution',
          description: `Chats aggregated by hour of day (UTC) across the ${days}-day window`,
          columns: ['Hour', 'Chats'],
          rows: busiestHours.map((h) => [
            `${h.hour.toString().padStart(2, '0')}:00`,
            h.count,
          ]),
        },
        {
          title: 'Popular Keywords',
          description: 'Top topics from the last 7 days',
          columns: ['Keyword', 'Mentions'],
          rows: popularQuestions.map((q) => [q.word, q.count]),
          totals:
            popularQuestions.length > 0
              ? ['Total', totalKeywordMentions]
              : undefined,
        },
      ],
    });
  };

  const daysSelect = (
    <Select value={days} onChange={(e) => setDays(Number(e.target.value))}>
      <option value={7}>Last 7 days</option>
      <option value={14}>Last 14 days</option>
      <option value={30}>Last 30 days</option>
      <option value={90}>Last 90 days</option>
    </Select>
  );

  return (
    <div className="p-6">
      <PageHeader
        title="Analytics"
        subtitle="Traffic, popular topics, and busiest hours"
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              icon={<Download size={14} />}
              disabled={!hasAnyData}
              onClick={exportCsv}
            >
              Export CSV
            </Button>
            {daysSelect}
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chats Over Time */}
        <Card>
          <CardHeader
            icon={<BarChart3 size={20} className="text-indigo-600" />}
            iconBg="bg-indigo-100"
            title="Chats Over Time"
            subtitle="Conversations started per day"
          />
          <div className="mt-4">
            {chatsOverTime.length === 0 ? (
              <EmptyState
                icon={BarChart3}
                title="No conversations in this period"
                description="Widen the date range or check your widget embed."
              />
            ) : (
              <>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chatsOverTime}>
                      <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} />
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 11, fill: chartColors.axisText }}
                        tickFormatter={(v: string) => v.slice(5)}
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
                        formatter={(value) => [formatNumber(Number(value)), 'Chats']}
                      />
                      <Line
                        type="monotone"
                        dataKey="count"
                        stroke={chartColors.primary}
                        strokeWidth={2}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-xs text-gray-500 mt-2">
                  Total: <span className="font-medium text-gray-700">{formatNumber(totalChats)}</span>
                </p>
              </>
            )}
          </div>
        </Card>

        {/* Busiest Hours */}
        <Card>
          <CardHeader
            icon={<Clock size={20} className="text-amber-600" />}
            iconBg="bg-amber-100"
            title="Busiest Hours"
            subtitle="When your visitors chat (across the selected period)"
          />
          <div className="mt-4">
            {busiestHours.every((h) => h.count === 0) ? (
              <EmptyState
                icon={Clock}
                title="No conversations in this period"
                description="Widen the date range to see hourly activity."
              />
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={hourLabels}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 10, fill: chartColors.axisText }}
                      interval={2}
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
                      formatter={(value) => [formatNumber(Number(value)), 'Chats']}
                    />
                    <Bar dataKey="count" fill={chartColors.bar} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </Card>

        {/* Popular Keywords */}
        <Card className="lg:col-span-2">
          <CardHeader
            icon={<Hash size={20} className="text-purple-600" />}
            iconBg="bg-purple-100"
            title="Popular Keywords"
            subtitle="Top topics from the last 7 days"
          />
          <div className="mt-4">
            {popularQuestions.length === 0 ? (
              <EmptyState
                icon={Hash}
                title="No keywords yet"
                description="Keywords appear after the analytics aggregation job runs."
              />
            ) : (
              <div className="flex flex-wrap gap-2">
                {popularQuestions.map((item) => (
                  <span
                    key={item.word}
                    className="inline-flex items-center gap-1.5 rounded-full bg-purple-50 border border-purple-100 px-3 py-1 text-sm text-purple-900"
                  >
                    <span className="font-medium">{item.word}</span>
                    <span className="text-xs text-purple-500">{formatNumber(item.count)}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>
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
