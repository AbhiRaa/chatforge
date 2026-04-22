import { NavLink } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { api } from '../../api/client.js';
import { useAuth } from '../../hooks/use-auth.js';
import { formatCompactNumber } from '../../lib/format.js';
import { FlameMark } from '../ui/FlameMark.js';
import { NAV_SECTIONS, type NavBadgeSource } from './nav-config.js';
import { useCommandPalette } from './command-palette-context.js';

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

interface DeltaWindow {
  today: number;
  sparkline: number[];
}

interface AnalyticsDeltas {
  conversations: DeltaWindow;
}

/**
 * Resolve a nav item's badge from live counters. Returns null when the
 * source hasn't loaded yet or its value is zero — better to show no badge
 * than "0" on a nav item, which reads as a broken fetch.
 */
function resolveBadge(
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

/**
 * Dev/prod indicator surfaced in the header subtitle. Vite exposes the
 * build mode via `import.meta.env.MODE` — 'development' during `pnpm dev`
 * and 'production' in a built bundle. That's all the info the header
 * needs; richer environment detection (staging, preview) can be added
 * later when we actually have those environments.
 */
function resolveEnvLabel(): string {
  const mode = import.meta.env.MODE;
  return mode === 'production' ? 'production' : 'development';
}

export function Sidebar() {
  const palette = useCommandPalette();
  const { user } = useAuth();
  const tenantId = user?.tenantId;

  // Tenant info for the header subtitle (slug, not the hardcoded "acme").
  const { data: tenant } = useQuery<TenantInfo>({
    queryKey: ['sidebar-tenant', tenantId],
    queryFn: () => api.get(`/tenants/${tenantId}`).then((r) => r.data),
    enabled: !!tenantId,
    staleTime: 5 * 60_000, // slug changes are rare
  });

  // Dashboard metrics feed the Conversations + Leads nav badges AND the
  // Assistant-live card's "7-day chats" fallback if deltas aren't loaded.
  const { data: metrics } = useQuery<DashboardMetrics>({
    queryKey: ['sidebar-dashboard-metrics'],
    queryFn: () => api.get('/admin/dashboard').then((r) => r.data),
    enabled: !!tenantId,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  // Lead review queue count drives the Lead Review nav badge. We use
  // `limit=1` to keep payload tiny; we only care about `.total`.
  const { data: reviewQueue } = useQuery<LeadReviewQueue>({
    queryKey: ['sidebar-review-queue'],
    queryFn: () =>
      api
        .get('/admin/leads/review', { params: { limit: 1 } })
        .then((r) => r.data),
    enabled: !!tenantId,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  // 7-day conversation sparkline for the Assistant-live tile.
  const { data: deltas } = useQuery<AnalyticsDeltas>({
    queryKey: ['sidebar-analytics-deltas'],
    queryFn: () => api.get('/admin/analytics/deltas').then((r) => r.data),
    enabled: !!tenantId,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
  });

  const tenantSlug = tenant?.slug ?? '…';
  const envLabel = resolveEnvLabel();

  return (
    <aside className="hidden lg:flex flex-col w-[232px] shrink-0 border-r border-line bg-bg-elev">
      {/* Header band */}
      <div className="flex items-center gap-2.5 h-14 px-4 border-b border-line">
        <FlameMark size={28} />
        <div className="leading-none min-w-0">
          <div className="text-[15px] font-semibold tracking-tight text-fg truncate">ChatForge</div>
          <div className="text-[10.5px] mono uppercase tracking-wider text-fg-subtle mt-0.5 truncate">
            {tenantSlug} · {envLabel}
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
                const badge = item.badgeSource
                  ? resolveBadge(item.badgeSource, metrics, reviewQueue)
                  : null;
                return (
                  <NavLink
                    key={item.id}
                    to={item.to}
                    end={item.to === '/'}
                    className={({ isActive }) => `nav-item ${isActive ? 'is-active' : ''}`.trim()}
                  >
                    <Icon size={15} />
                    <span className="flex-1">{item.label}</span>
                    {badge ? (
                      item.badgeAccent ? (
                        <span className="inline-flex items-center gap-1 text-[10.5px] mono text-accent-ink bg-accent-weak rounded px-1.5 py-0.5">
                          {badge}
                        </span>
                      ) : (
                        <span className="text-[10.5px] mono text-fg-subtle">{badge}</span>
                      )
                    ) : null}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Assistant live tile — real 7-day chat sparkline */}
      <AssistantLiveTile sparkline={deltas?.conversations.sparkline} />
    </aside>
  );
}

/**
 * Mini sparkline + 7-day total in the sidebar footer. Driven by the same
 * /admin/analytics/deltas endpoint that powers AnalyticsPage's KPI strip.
 * The "live" dot is ornamental — the widget is always reachable once a
 * publishable API key exists, and the chats that landed in the last 7
 * days are already authoritative for "is anything happening".
 */
function AssistantLiveTile({ sparkline }: { sparkline: number[] | undefined }) {
  const total = sparkline?.reduce((sum, n) => sum + n, 0) ?? 0;

  return (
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
          <div className="mono tnum text-[15px] font-medium leading-tight mt-0.5 text-fg">
            {formatCompactNumber(total)}
          </div>
        </div>
        <Sparkline values={sparkline ?? []} width={80} height={28} />
      </div>
    </div>
  );
}

/**
 * Tiny inline SVG sparkline. Values are assumed oldest-first (matching the
 * deltas endpoint's contract). Flat/empty series renders a straight line
 * at the baseline rather than a blank box.
 */
function Sparkline({
  values,
  width,
  height,
}: {
  values: number[];
  width: number;
  height: number;
}) {
  if (values.length === 0) {
    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        height={height}
        preserveAspectRatio="none"
        aria-hidden
      >
        <path
          className="spark-line"
          d={`M0,${height - 2} L${width},${height - 2}`}
        />
      </svg>
    );
  }

  const max = Math.max(...values, 1);
  const stepX = values.length === 1 ? 0 : width / (values.length - 1);
  const pad = 2;
  const usableHeight = height - pad * 2;

  // Build the line path and the area-fill path. The area closes back to
  // the baseline so the subtle tint reads as "volume" rather than a line.
  const points = values.map((v, i) => {
    const x = values.length === 1 ? width / 2 : i * stepX;
    const y = pad + usableHeight - (v / max) * usableHeight;
    return { x, y };
  });

  const lineD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' ');
  const areaD = `${lineD} L${width},${height} L0,${height} Z`;

  return (
    <svg
      className="shrink-0"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      preserveAspectRatio="none"
      aria-hidden
    >
      <path className="spark-area" d={areaD} />
      <path className="spark-line" d={lineD} />
    </svg>
  );
}
