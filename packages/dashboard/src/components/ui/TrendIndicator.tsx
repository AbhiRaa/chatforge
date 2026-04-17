import { TrendingUp, TrendingDown, Minus } from 'lucide-react';

interface TrendIndicatorProps {
  current: number;
  previous: number;
}

export function TrendIndicator({ current, previous }: TrendIndicatorProps) {
  if (previous === 0) return <Minus size={14} className="text-gray-400" />;
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct > 0) {
    return (
      <span className="flex items-center gap-0.5 text-xs text-green-600">
        <TrendingUp size={14} /> +{pct}%
      </span>
    );
  }
  if (pct < 0) {
    return (
      <span className="flex items-center gap-0.5 text-xs text-red-600">
        <TrendingDown size={14} /> {pct}%
      </span>
    );
  }
  return <Minus size={14} className="text-gray-400" />;
}
