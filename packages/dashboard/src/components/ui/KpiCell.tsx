import type { ReactNode } from 'react';

interface KpiCellProps {
  kicker: string;
  value: ReactNode;
  sub?: ReactNode;
  /** 3px orange rail inside the right edge + accent-ink ink */
  accent?: boolean;
  /** danger-colored value ink */
  danger?: boolean;
  trend?: ReactNode;
  onClick?: () => void;
  className?: string;
}

/**
 * Token-styled KPI card. 10.5px mono kicker + 24px mono tnum value + 11.5px sub.
 * Matches the KPI strip pattern from ChatForge App v2.html.
 */
export function KpiCell({
  kicker,
  value,
  sub,
  accent,
  danger,
  trend,
  onClick,
  className = '',
}: KpiCellProps) {
  const clickable = typeof onClick === 'function';
  const base = `cf-card p-4 ${accent ? 'relative' : ''} ${
    clickable ? 'cursor-pointer hover:border-line-strong' : ''
  } ${className}`.trim();

  return (
    <div
      className={base}
      onClick={onClick}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div
          className={`text-[10.5px] mono uppercase tracking-wider ${
            accent ? 'text-accent-ink' : 'text-fg-subtle'
          }`}
        >
          {kicker}
        </div>
        {trend}
      </div>
      <div
        className={`mono tnum text-[24px] font-medium mt-1 ${
          danger ? 'text-danger' : accent ? 'text-accent-ink' : 'text-fg'
        }`}
      >
        {value}
      </div>
      {sub !== undefined && sub !== null && (
        <div className="text-[11.5px] text-fg-subtle">{sub}</div>
      )}
      {accent && (
        <div
          className="absolute inset-y-0 right-0 w-[3px] bg-accent rounded-r-[10px]"
          aria-hidden
        />
      )}
    </div>
  );
}
