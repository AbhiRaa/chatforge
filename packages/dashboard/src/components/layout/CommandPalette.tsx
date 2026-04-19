import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Sun, Moon } from 'lucide-react';
import { ALL_NAV_ITEMS } from './nav-config.js';
import { useCommandPalette } from './command-palette-context.js';
import { useTheme } from '../../hooks/use-theme.js';

interface Command {
  id: string;
  label: string;
  section: string;
  run: () => void;
  Icon: (props: { size?: number; className?: string }) => ReactElement;
}

export function CommandPalette() {
  const { open, hide } = useCommandPalette();
  const navigate = useNavigate();
  const { resolved, setMode } = useTheme();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const commands = useMemo<Command[]>(() => {
    const navCommands: Command[] = ALL_NAV_ITEMS.map((item) => ({
      id: `nav:${item.id}`,
      label: item.label,
      section: item.section,
      run: () => {
        navigate(item.to);
        hide();
      },
      Icon: (props) => {
        const Icon = item.icon;
        return <Icon {...props} />;
      },
    }));

    const actionCommands: Command[] = [
      {
        id: 'action:theme',
        label: resolved === 'dark' ? 'Toggle theme — switch to light' : 'Toggle theme — switch to dark',
        section: 'Actions',
        run: () => {
          setMode(resolved === 'dark' ? 'light' : 'dark');
          hide();
        },
        Icon: (props) => (resolved === 'dark' ? <Sun {...props} /> : <Moon {...props} />),
      },
    ];

    return [...navCommands, ...actionCommands];
  }, [navigate, hide, resolved, setMode]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.section.toLowerCase().includes(q),
    );
  }, [query, commands]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const t = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        hide();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => Math.max(i - 1, 0));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const cmd = filtered[activeIndex];
        if (cmd) cmd.run();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, hide, filtered, activeIndex]);

  if (!open) return null;

  let lastSection: string | null = null;

  return (
    <div className="fixed inset-0 z-50">
      <div
        className="absolute inset-0"
        style={{ background: 'rgba(10,10,9,.55)', backdropFilter: 'blur(4px)' }}
        onClick={hide}
        aria-hidden
      />
      <div
        role="dialog"
        aria-label="Command palette"
        className="relative mx-auto mt-[12vh] w-[min(620px,92vw)] cf-card overflow-hidden shadow-2xl"
      >
        <div className="flex items-center gap-2 h-12 px-4 border-b border-line">
          <Search size={15} className="text-fg-subtle" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to page…"
            className="flex-1 bg-transparent text-[14px] outline-none placeholder:text-fg-subtle text-fg"
          />
          <span className="kbd">esc</span>
        </div>

        <div className="max-h-[60vh] overflow-y-auto py-1.5 text-[13.5px]">
          {filtered.length === 0 && (
            <div className="px-4 py-6 text-center text-fg-subtle text-[13px]">No matches</div>
          )}
          {filtered.map((cmd, idx) => {
            const showHeader = cmd.section !== lastSection;
            lastSection = cmd.section;
            const isActive = idx === activeIndex;
            return (
              <div key={cmd.id}>
                {showHeader && (
                  <div className="px-4 pt-2 pb-1 text-[10.5px] mono uppercase tracking-wider text-fg-subtle">
                    {cmd.section}
                  </div>
                )}
                <button
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => cmd.run()}
                  className={`w-full flex items-center gap-3 px-4 py-2 text-left transition-colors ${
                    isActive ? 'bg-bg-sunken text-fg' : 'text-fg-muted'
                  }`}
                >
                  <cmd.Icon size={15} className="shrink-0" />
                  <span className="flex-1 truncate">{cmd.label}</span>
                  <span className="text-[10.5px] mono text-fg-subtle">{cmd.section}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
