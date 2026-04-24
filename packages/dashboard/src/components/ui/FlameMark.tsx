interface FlameMarkProps {
  size?: number;
  className?: string;
}

export function FlameMark({ size = 28, className = '' }: FlameMarkProps) {
  // Keep the inner spark proportional to the container (default 28→10 ≈ 0.36)
  // so the mark reads correctly at tiny sizes (12px for inline text glyphs).
  const spark = Math.max(4, Math.round(size * 0.36));
  const radius = Math.max(2, Math.round(size * 0.28));
  return (
    <div
      className={`flame-mark ${className}`.trim()}
      style={{ width: size, height: size, borderRadius: radius, flexShrink: 0 }}
      aria-hidden
    >
      <div className="flame-spark" style={{ width: spark, height: spark }} />
    </div>
  );
}
