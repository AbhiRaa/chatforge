import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { api } from '../../api/client.js';
import { useAuth } from '../../hooks/use-auth.js';
import { formatCompactNumber } from '../../lib/format.js';
import { FlameMark } from '../ui/FlameMark.js';
import { Sidebar } from './Sidebar.js';
import { TopBar } from './TopBar.js';
import { CommandPalette } from './CommandPalette.js';
import { CommandPaletteProvider } from './command-palette-context.js';
import { DeletionBanner } from './DeletionBanner.js';
import { NAV_SECTIONS, type NavBadgeSource } from './nav-config.js';

export function AppShell() {
  return (
    <CommandPaletteProvider>
      <AppShellInner />
    </CommandPaletteProvider>
  );
}

interface TenantInfo {
  id: string;
  slug: string;
}

interface DashboardMetrics {
  totalConversations: number;
  leadsToday: number;
}

interface LeadReviewQueue {
  total: number;
}

function resolveMobileBadge(
  source: NavBadgeSource,
  metrics: DashboardMetrics | undefined,
  reviewQueue: LeadReviewQueue | undefined,
): string | null {
  switch (source) {
    case 'conversationsTotal': {
      const n = metrics?.totalConversations ?? 0;
      return n > 0 ? formatCompactNumber(n) : null;
    }
    case 'leadsToday': {
      const n = metrics?.leadsToday ?? 0;
      return n > 0 ? `${n} new` : null;
    }
    case 'leadReviewQueue': {
      const n = reviewQueue?.total ?? 0;
      return n > 0 ? String(n) : null;
    }
  }
}

function resolveEnvLabel(): string {
  const mode = import.meta.env.MODE;
  return mode === 'production' ? 'production' : 'development';
}

function AppShellInner() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const { user } = useAuth();
  const tenantId = user?.tenantId;

  // Mobile drawer reuses the same queries as the desktop Sidebar so
  // react-query serves them from cache; no extra network.
  const { data: tenant } = useQuery<TenantInfo>({
    queryKey: ['sidebar-tenant', tenantId],
    queryFn: () => api.get(`/tenants/${tenantId}`).then((r) => r.data),
    enabled: !!tenantId && mobileOpen,
    staleTime: 5 * 60_000,
  });

  const { data: metrics } = useQuery<DashboardMetrics>({
    queryKey: ['sidebar-dashboard-metrics'],
    queryFn: () => api.get('/admin/dashboard').then((r) => r.data),
    enabled: !!tenantId && mobileOpen,
  });

  const { data: reviewQueue } = useQuery<LeadReviewQueue>({
    queryKey: ['sidebar-review-queue'],
    queryFn: () =>
      api
        .get('/admin/leads/review', { params: { limit: 1 } })
        .then((r) => r.data),
    enabled: !!tenantId && mobileOpen,
  });

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const tenantSlug = tenant?.slug ?? '…';
  const envLabel = resolveEnvLabel();

  return (
    <div className="flex h-screen bg-bg text-fg">
      <Sidebar />

      {/* Mobile sidebar drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-40">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden
          />
          <aside className="absolute inset-y-0 left-0 w-[260px] bg-bg-elev border-r border-line flex flex-col">
            <div className="flex items-center gap-2.5 h-14 px-4 border-b border-line">
              <FlameMark size={28} />
              <div className="leading-none flex-1 min-w-0">
                <div className="text-[15px] font-semibold tracking-tight truncate">ChatForge</div>
                <div className="text-[10.5px] mono uppercase tracking-wider text-fg-subtle mt-0.5 truncate">
                  {tenantSlug} · {envLabel}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="h-8 w-8 grid place-items-center rounded-md text-fg-muted hover:text-fg hover:bg-bg-sunken"
                aria-label="Close navigation"
              >
                <X size={16} />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-4 py-3 space-y-5 text-[13px]">
              {NAV_SECTIONS.map((section) => (
                <div key={section.id}>
                  <div className="text-[10.5px] mono uppercase tracking-wider text-fg-subtle px-2 mb-1.5">
                    {section.label}
                  </div>
                  <div className="space-y-0.5">
                    {section.items.map((item) => {
                      const Icon = item.icon;
                      const badge = item.badgeSource
                        ? resolveMobileBadge(
                            item.badgeSource,
                            metrics,
                            reviewQueue,
                          )
                        : null;
                      return (
                        <NavLink
                          key={item.id}
                          to={item.to}
                          end={item.to === '/'}
                          className={({ isActive }) =>
                            `nav-item ${isActive ? 'is-active' : ''}`.trim()
                          }
                        >
                          <Icon size={15} />
                          <span className="flex-1">{item.label}</span>
                          {badge ? (
                            item.badgeAccent ? (
                              <span className="inline-flex items-center gap-1 text-[10.5px] mono text-accent-ink bg-accent-weak rounded px-1.5 py-0.5">
                                {badge}
                              </span>
                            ) : (
                              <span className="text-[10.5px] mono text-fg-subtle">
                                {badge}
                              </span>
                            )
                          ) : null}
                        </NavLink>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
          </aside>
        </div>
      )}

      <main className="flex-1 flex flex-col min-w-0">
        <TopBar onOpenMobileSidebar={() => setMobileOpen(true)} />
        <DeletionBanner />
        {/* id + scrollbar-gutter: stable keeps the scrollbar's space
            reserved even when content doesn't overflow, so modal-open never
            causes a horizontal layout shift. ModalShell also locks this
            container (not body) so the right element stops scrolling when
            modals are active. */}
        <div
          id="app-scroll"
          className="flex-1 overflow-auto"
          style={{ scrollbarGutter: 'stable' }}
        >
          <Outlet />
        </div>
      </main>

      <CommandPalette />
    </div>
  );
}
