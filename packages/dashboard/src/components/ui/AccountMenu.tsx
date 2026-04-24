import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
} from 'react';
import { LogOut, Settings as SettingsIcon } from 'lucide-react';

interface AccountMenuProps {
  name: string;
  email: string;
  role?: string | null;
  initials: string;
  onNavigateSettings: () => void;
  onSignOut: () => void;
}

interface MenuItem {
  id: string;
  label: string;
  icon: ReactElement;
  onSelect: () => void;
  /** Renders a divider above this item when true. */
  dividerAbove?: boolean;
}

/**
 * Avatar dropdown for the TopBar. Visual language matches CommandPalette and
 * ModalShell — same tokens, same entry animation, same row hover.
 */
export function AccountMenu({
  name,
  email,
  role,
  initials,
  onNavigateSettings,
  onSignOut,
}: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const items: MenuItem[] = [
    {
      id: 'settings',
      label: 'Settings',
      icon: <SettingsIcon size={14} />,
      onSelect: () => {
        setOpen(false);
        onNavigateSettings();
      },
    },
    {
      id: 'signout',
      label: 'Sign out',
      icon: <LogOut size={14} />,
      dividerAbove: true,
      onSelect: () => {
        setOpen(false);
        onSignOut();
      },
    },
  ];

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(0);
    const t = setTimeout(() => itemRefs.current[0]?.focus(), 0);
    return () => clearTimeout(t);
  }, [open]);

  const onMenuKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = Math.min(activeIndex + 1, items.length - 1);
      setActiveIndex(next);
      itemRefs.current[next]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = Math.max(activeIndex - 1, 0);
      setActiveIndex(prev);
      itemRefs.current[prev]?.focus();
    }
  };

  return (
    <div ref={wrapperRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="ml-1 h-8 w-8 rounded-full bg-bg-sunken border border-line grid place-items-center text-[12px] font-medium text-fg hover:border-[color:var(--line-strong)] transition-colors"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Open account menu"
        title={name || email}
      >
        {initials}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Account"
          onKeyDown={onMenuKey}
          className="absolute right-0 top-full mt-2 w-[248px] bg-bg-elev border border-line rounded-[10px] shadow-2xl z-50 overflow-hidden"
          style={{ animation: 'popoverIn 0.15s cubic-bezier(0.2, 0.7, 0.3, 1)', transformOrigin: 'top right' }}
        >
          <div className="px-3 py-2.5">
            <div className="min-w-0">
              <div className="text-[13.5px] font-medium text-fg truncate">
                {name || '—'}
              </div>
              {role && (
                <div className="mt-0.5 flex items-center gap-2 min-w-0">
                  <span className="chip chip-accent uppercase shrink-0">{role}</span>
                </div>
              )}
              <div className="text-[12px] text-fg-muted mono truncate mt-0.5">
                {email}
              </div>
            </div>
          </div>

          <div className="border-t border-line" />

          <div className="py-1">
            {items.map((item, idx) => (
              <div key={item.id}>
                {item.dividerAbove && <div className="my-1 border-t border-line" />}
                <button
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  role="menuitem"
                  onClick={item.onSelect}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13.5px] text-left transition-colors ${
                    idx === activeIndex ? 'bg-bg-sunken text-fg' : 'text-fg-muted'
                  } hover:bg-bg-sunken hover:text-fg`}
                >
                  <span className="shrink-0 text-fg-subtle">{item.icon}</span>
                  <span className="flex-1 truncate">{item.label}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
