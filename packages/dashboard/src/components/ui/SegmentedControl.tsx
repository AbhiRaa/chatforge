interface SegOption<T extends string> {
  id: T;
  label: string;
  count?: number;
}

interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegOption<T>>;
  value: T;
  onChange: (id: T) => void;
  className?: string;
  size?: 'sm' | 'md';
}

/**
 * Token-styled segmented control. Maps to the `.seg` rule in tokens.css.
 * Used on every list page with tab filters + the auth segmented-tab patterns.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className = '',
  size = 'sm',
}: SegmentedControlProps<T>) {
  const h = size === 'sm' ? 'h-8' : 'h-9';
  return (
    <div className={`seg flex ${h} p-0.5 text-[12px] ${className}`.trim()}>
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          onClick={() => onChange(opt.id)}
          className={`${value === opt.id ? 'is-active' : ''} px-3 rounded-[5px] whitespace-nowrap`.trim()}
        >
          {opt.label}
          {opt.count !== undefined && (
            <span className="ml-1.5 mono tnum text-fg-subtle">{opt.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}
