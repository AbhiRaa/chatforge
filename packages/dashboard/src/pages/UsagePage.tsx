import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MessageSquare, Zap } from 'lucide-react';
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
  LoadingSkeleton,
} from '../components/ui/index.js';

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

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

export function UsagePage() {
  const [days, setDays] = useState(30);

  const { data, isLoading, isError, error, refetch } = useQuery<UsageData>({
    queryKey: ['usage', days],
    queryFn: () =>
      api
        .get('/admin/usage', { params: { days } })
        .then((r) => r.data),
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

  const chartData = [...(data?.history ?? [])]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((record) => ({
      date: formatDate(record.date),
      totalMessages: record.totalMessages,
      totalTokens: record.totalTokens,
    }));

  const sortedHistory = [...(data?.history ?? [])].sort((a, b) =>
    b.date.localeCompare(a.date),
  );

  return (
    <div>
      <PageHeader
        title="Usage"
        actions={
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
        }
      />

      {/* Today's Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
        <Card>
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-lg bg-indigo-100 flex items-center justify-center">
              <MessageSquare size={24} className="text-indigo-600" />
            </div>
            <div>
              <p className="text-sm text-gray-500">Messages Today</p>
              <p className="text-2xl font-bold text-gray-900">
                {formatNumber(data?.today.messages ?? 0)}
              </p>
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-lg bg-emerald-100 flex items-center justify-center">
              <Zap size={24} className="text-emerald-600" />
            </div>
            <div>
              <p className="text-sm text-gray-500">Tokens Today</p>
              <p className="text-2xl font-bold text-gray-900">
                {formatNumber(data?.today.tokens ?? 0)}
              </p>
            </div>
          </div>
        </Card>
      </div>

      {/* Usage Over Time Chart */}
      <Card title="Usage Over Time" className="mb-6">
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 11 }}
              />
              <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  fontSize: 12,
                  borderRadius: 8,
                  border: '1px solid #e5e7eb',
                }}
              />
              <Legend />
              <Line
                type="monotone"
                dataKey="totalMessages"
                name="Messages"
                stroke="#4F46E5"
                strokeWidth={2}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="totalTokens"
                name="Tokens"
                stroke="#10B981"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Daily Breakdown Table */}
      <Card title="Daily Breakdown">
        <div className="rounded-lg border border-gray-200 overflow-hidden">
          <Table>
            <Table.Head>
              <Table.Row>
                <Table.HeaderCell>Date</Table.HeaderCell>
                <Table.HeaderCell>Messages</Table.HeaderCell>
                <Table.HeaderCell>Tokens</Table.HeaderCell>
              </Table.Row>
            </Table.Head>
            <Table.Body>
              {sortedHistory.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-5 py-8 text-center text-sm text-gray-500">
                    No usage data yet
                  </td>
                </tr>
              ) : (
                sortedHistory.map((record) => (
                  <Table.Row key={record.id}>
                    <Table.Cell className="whitespace-nowrap">
                      {formatDate(record.date)}
                    </Table.Cell>
                    <Table.Cell>{record.totalMessages.toLocaleString()}</Table.Cell>
                    <Table.Cell>{record.totalTokens.toLocaleString()}</Table.Cell>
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
