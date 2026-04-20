import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../hooks/use-theme.js';

/**
 * Binary light/dark toggle styled to match the redesigned TopBar:
 * a token-based 8x8 square icon button. Clicking flips to the opposite
 * of the currently resolved theme (system preference becomes an explicit
 * choice on first click — same behavior as the TopBar control).
 */
export function ThemeToggle() {
  const { resolved, setMode } = useTheme();
  const next = resolved === 'dark' ? 'light' : 'dark';

  return (
    <button
      type="button"
      onClick={() => setMode(next)}
      className="h-8 w-8 grid place-items-center rounded-md border border-line bg-bg-elev text-fg-muted hover:text-fg transition-colors"
      aria-label="Toggle theme"
      title={resolved === 'dark' ? 'Switch to light' : 'Switch to dark'}
    >
      {resolved === 'dark' ? <Moon size={15} /> : <Sun size={15} />}
    </button>
  );
}
