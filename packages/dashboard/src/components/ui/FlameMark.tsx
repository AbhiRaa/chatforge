interface FlameMarkProps {
  size?: number;
  className?: string;
}

export function FlameMark({ size = 28, className = '' }: FlameMarkProps) {
  return (
    <div
      className={`flame-mark ${className}`.trim()}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <div className="flame-spark" />
    </div>
  );
}
