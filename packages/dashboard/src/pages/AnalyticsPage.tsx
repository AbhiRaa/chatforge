import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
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

interface AnalyticsData {
  chatsOverTime: Array<{ date: string; count: number }>;
  popularQuestions: Array<{ word: string; count: number }>;
  busiestHours: Array<{ hour: number; count: number }>;
}

export function AnalyticsPage() {
  const [days, setDays] = useState(30);

  const { data, isLoading, isError, error, refetch } = useQuery<AnalyticsData>({
    queryKey: ['analytics', days],
    queryFn: () => api.get('/admin/analytics', { params: { days } }).then((r) => r.data),
  });

  if (isLoading) {
    return (
      <div className="animate-pulse space-y-6">
        <div className="h-8 w-48 bg-gray-200 rounded" />
        <div className="h-80 bg-gray-200 rounded-xl" />
      </div>
    );
  }

  if (isError) {
    return (
      <div>
        <h2 className="text-2xl font-bold text-gray-900 mb-6">Analytics</h2>
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }

  const hourLabels = data?.busiestHours.map((h) => ({
    ...h,
    label: `${h.hour.toString().padStart(2, '0')}:00`,
  }));

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Analytics</h2>
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
        >
          <option value={7}>Last 7 days</option>
          <option value={14}>Last 14 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chats Over Time */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h3 className="font-medium text-gray-900 mb-4">Chats Over Time</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data?.chatsOverTime}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v: string) => v.slice(5)}
                />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    fontSize: 12,
                    borderRadius: 8,
                    border: '1px solid #e5e7eb',
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="count"
                  stroke="#4F46E5"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Busiest Hours */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h3 className="font-medium text-gray-900 mb-4">Busiest Hours</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hourLabels}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={2} />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    fontSize: 12,
                    borderRadius: 8,
                    border: '1px solid #e5e7eb',
                  }}
                />
                <Bar dataKey="count" fill="#818CF8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Popular Words */}
        <div className="bg-white rounded-xl border border-gray-200 p-5 lg:col-span-2">
          <h3 className="font-medium text-gray-900 mb-4">Popular Keywords</h3>
          {data?.popularQuestions.length === 0 ? (
            <p className="text-gray-500 text-sm">No data yet</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {data?.popularQuestions.map((item) => {
                const maxCount = data.popularQuestions[0]?.count ?? 1;
                const opacity = 0.4 + (item.count / maxCount) * 0.6;
                const size = 0.75 + (item.count / maxCount) * 0.75;
                return (
                  <span
                    key={item.word}
                    className="inline-block px-3 py-1 rounded-full bg-indigo-100 text-indigo-800 font-medium"
                    style={{ opacity, fontSize: `${size}rem` }}
                  >
                    {item.word}
                    <span className="ml-1 text-indigo-400 text-xs">({item.count})</span>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
