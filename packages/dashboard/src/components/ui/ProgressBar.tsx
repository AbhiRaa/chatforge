interface ProgressBarProps {
  /** 0-100 percent fill */
  value: number;
  /** height in px; default 6 (h-1.5) */
  height?: number;
  /** width in px; omitted means w-full */
  width?: number;
  /** tailwind bg class for the fill; default bg-accent */
  fillClass?: string;
  className?: string;
}

/**
 * Token-styled progress bar. Track = bg-bg-sunken, fill = --accent by default.
 */
export function ProgressBar({
  value,
  height = 6,
  width,
  fillClass = 'bg-accent',
  className = '',
}: ProgressBarProps) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div
      className={`bg-bg-sunken rounded-full overflow-hidden ${width ? '' : 'w-full'} ${className}`.trim()}
      style={{ height: `${height}px`, ...(width ? { width: `${width}px` } : {}) }}
    >
      <div className={`h-full ${fillClass}`} style={{ width: `${pct}%` }} />
    </div>
  );
}
