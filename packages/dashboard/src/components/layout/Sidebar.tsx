import { NavLink } from 'react-router-dom';
import { Search } from 'lucide-react';
import { FlameMark } from '../ui/FlameMark.js';
import { NAV_SECTIONS } from './nav-config.js';
import { useCommandPalette } from './command-palette-context.js';

export function Sidebar({ tenantSlug = 'acme', env = 'production' }: { tenantSlug?: string; env?: string }) {
  const palette = useCommandPalette();

  return (
    <aside className="hidden lg:flex flex-col w-[232px] shrink-0 border-r border-line bg-bg-elev">
      {/* Header band */}
      <div className="flex items-center gap-2.5 h-14 px-4 border-b border-line">
        <FlameMark size={28} />
        <div className="leading-none min-w-0">
          <div className="text-[15px] font-semibold tracking-tight text-fg truncate">ChatForge</div>
          <div className="text-[10.5px] mono uppercase tracking-wider text-fg-subtle mt-0.5 truncate">
            {tenantSlug} · {env}
          </div>
        </div>
      </div>

      {/* Jump to... pill */}
      <div className="px-3 pt-3">
        <button
          type="button"
          onClick={palette.show}
          className="w-full flex items-center gap-2 h-8 px-2.5 rounded-md border border-line bg-bg text-fg-subtle hover:text-fg hover:border-line-strong transition-colors"
        >
          <Search size={14} />
          <span className="text-[12.5px] flex-1 text-left">Jump to…</span>
          <span className="kbd">⌘K</span>
        </button>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto px-4 py-3 space-y-5 text-[13px]">
        {NAV_SECTIONS.map((section) => (
          <div key={section.id}>
            <div className="text-[10.5px] mono uppercase tracking-wider text-fg-subtle px-2 mb-1.5">
              {section.label}
            </div>
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.id}
                    to={item.to}
                    end={item.to === '/'}
                    className={({ isActive }) => `nav-item ${isActive ? 'is-active' : ''}`.trim()}
                  >
                    <Icon size={15} />
                    <span className="flex-1">{item.label}</span>
                    {item.metaAccent ? (
                      <span className="inline-flex items-center gap-1 text-[10.5px] mono text-accent-ink bg-accent-weak rounded px-1.5 py-0.5">
                        {item.metaAccent}
                      </span>
                    ) : item.meta ? (
                      <span className="text-[10.5px] mono text-fg-subtle">{item.meta}</span>
                    ) : null}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Assistant live tile */}
      <div className="m-3 cf-card p-3">
        <div className="flex items-center gap-2 mb-2">
          <span className="live-dot shrink-0" />
          <span className="text-[10.5px] mono uppercase tracking-wider text-fg-muted">
            Assistant live
          </span>
        </div>
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10.5px] text-fg-subtle">7-day chats</div>
            <div className="mono tnum text-[15px] font-medium leading-tight mt-0.5 text-fg">8,432</div>
          </div>
          <svg
            className="shrink-0"
            viewBox="0 0 80 28"
            width="80"
            height="28"
            preserveAspectRatio="none"
            aria-hidden
          >
            <path
              className="spark-area"
              d="M0,22 L0,18 L10,20 L20,14 L30,16 L40,10 L50,12 L60,6 L70,9 L80,4 L80,28 L0,28 Z"
            />
            <path
              className="spark-line"
              d="M0,18 L10,20 L20,14 L30,16 L40,10 L50,12 L60,6 L70,9 L80,4"
            />
          </svg>
        </div>
      </div>
    </aside>
  );
}
