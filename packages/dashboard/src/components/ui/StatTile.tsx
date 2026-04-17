import type { ReactNode } from 'react';
import { Card } from './Card.js';

type Emphasis = 'amber' | 'red' | 'green';
type Accent = 'amber';

interface StatTileProps {
  icon: ReactNode;
  iconBg: string;
  label: string;
  value: string | number;
  sub?: ReactNode;
  trend?: ReactNode;
  emphasis?: Emphasis;
  accent?: Accent;
  onClick?: () => void;
}

const EMPHASIS_CLS: Record<Emphasis, string> = {
  amber: 'text-amber-700',
  red: 'text-red-700',
  green: 'text-green-700',
};

export function StatTile({
  icon,
  iconBg,
  label,
  value,
  sub,
  trend,
  emphasis,
  accent,
  onClick,
}: StatTileProps) {
  const hasPositive = typeof value === 'number' ? value > 0 : true;
  const valueCls = emphasis && hasPositive ? EMPHASIS_CLS[emphasis] : 'text-gray-900';
  const borderCls =
    accent === 'amber' && hasPositive ? 'border-amber-200' : 'border-gray-200';

  const body = (
    <div className="flex items-center gap-3 min-w-0">
      <div
        className={`w-9 h-9 rounded-lg ${iconBg} flex items-center justify-center shrink-0`}
      >
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-gray-500 truncate">{label}</p>
        <div className="flex items-center gap-2">
          <p className={`text-xl font-semibold leading-tight ${valueCls}`}>{value}</p>
          {trend}
        </div>
        {sub ? <p className="text-xs text-gray-400 mt-0.5 truncate">{sub}</p> : null}
      </div>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`text-left bg-white rounded-xl border ${borderCls} !p-4 h-full w-full hover:border-gray-300 hover:bg-gray-50 transition-colors`}
      >
        {body}
      </button>
    );
  }

  return (
    <Card className={`!p-4 h-full ${borderCls}`}>
      {body}
    </Card>
  );
}

interface StatTileGridProps {
  count: 3 | 4 | 5 | 6;
  children: ReactNode;
  className?: string;
}

const GRID_COLS: Record<StatTileGridProps['count'], string> = {
  3: 'grid-cols-1 sm:grid-cols-3',
  4: 'grid-cols-2 lg:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5',
  6: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6',
};

export function StatTileGrid({ count, children, className = '' }: StatTileGridProps) {
  return (
    <div className={`grid ${GRID_COLS[count]} gap-3 mb-6 ${className}`}>{children}</div>
  );
}
