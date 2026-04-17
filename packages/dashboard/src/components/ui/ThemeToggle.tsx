import { Moon, Monitor, Sun, type LucideIcon } from 'lucide-react';
import { useTheme, type ThemeMode } from '../../hooks/use-theme.js';

const OPTIONS: { mode: ThemeMode; label: string; Icon: LucideIcon }[] = [
  { mode: 'light', label: 'Light', Icon: Sun },
  { mode: 'system', label: 'System', Icon: Monitor },
  { mode: 'dark', label: 'Dark', Icon: Moon },
];

export function ThemeToggle() {
  const { mode, setMode } = useTheme();
  const activeIndex = Math.max(
    0,
    OPTIONS.findIndex((o) => o.mode === mode),
  );

  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className="relative inline-flex items-center bg-gray-100 dark:bg-slate-700/60 ring-1 ring-gray-200 dark:ring-slate-600 rounded-full p-1"
    >
      <div
        aria-hidden="true"
        className="absolute top-1 left-1 w-8 h-8 rounded-full bg-white dark:bg-indigo-500 shadow-sm ring-1 ring-black/5 dark:ring-indigo-400/60 transition-transform duration-300 ease-out motion-reduce:transition-none"
        style={{ transform: `translateX(${activeIndex * 100}%)` }}
      />
      {OPTIONS.map(({ mode: m, label, Icon }) => {
        const active = m === mode;
        return (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${label} theme`}
            title={`${label} theme`}
            onClick={() => setMode(m)}
            className={`relative z-10 w-8 h-8 flex items-center justify-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1 focus-visible:ring-offset-gray-100 ${
              active ? 'text-gray-900' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <Icon size={16} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
