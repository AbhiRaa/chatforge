import type { ComponentType } from 'react';
import {
  LayoutDashboard,
  MessageSquare,
  Users,
  ShieldAlert,
  BookOpen,
  Palette,
  Plug,
  BarChart3,
  Activity,
  Timer,
  Settings as SettingsIcon,
  Key,
  LayoutGrid,
} from 'lucide-react';

type IconComponent = ComponentType<{ size?: number; className?: string }>;

/**
 * Which live counter drives this nav item's badge. The Sidebar component
 * reads the resolved value from its data hooks and formats it — config
 * stays pure, so nav-config.ts never has to import react-query.
 */
export type NavBadgeSource =
  | 'conversationsTotal'
  | 'leadsToday'
  | 'leadReviewQueue';

export interface NavItem {
  id: string;
  label: string;
  to: string;
  icon: IconComponent;
  /** Live counter source; Sidebar wires this to the real backend value. */
  badgeSource?: NavBadgeSource;
  /** Whether the badge should use the accent (callout) tint vs subtle. */
  badgeAccent?: boolean;
}

export interface NavSection {
  id: string;
  label: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    id: 'operate',
    label: 'Operate',
    items: [
      { id: 'overview', label: 'Overview', to: '/', icon: LayoutDashboard },
      {
        id: 'conversations',
        label: 'Conversations',
        to: '/conversations',
        icon: MessageSquare,
        badgeSource: 'conversationsTotal',
      },
      {
        id: 'leads',
        label: 'Leads',
        to: '/leads',
        icon: Users,
        badgeSource: 'leadsToday',
        badgeAccent: true,
      },
      {
        id: 'leadReview',
        label: 'Lead Review',
        to: '/leads/review',
        icon: ShieldAlert,
        badgeSource: 'leadReviewQueue',
      },
    ],
  },
  {
    id: 'build',
    label: 'Build',
    items: [
      { id: 'knowledge', label: 'Knowledge', to: '/knowledge', icon: BookOpen },
      { id: 'widget', label: 'Widget', to: '/widget', icon: Palette },
      { id: 'integrations', label: 'Integrations', to: '/integrations', icon: Plug },
    ],
  },
  {
    id: 'observe',
    label: 'Observe',
    items: [
      { id: 'analytics', label: 'Analytics', to: '/analytics', icon: BarChart3 },
      { id: 'usage', label: 'Usage', to: '/usage', icon: Activity },
      { id: 'schedulers', label: 'Schedulers', to: '/schedulers', icon: Timer },
    ],
  },
  {
    id: 'admin',
    label: 'Admin',
    items: [
      { id: 'settings', label: 'Settings', to: '/settings', icon: SettingsIcon },
      { id: 'apiKeys', label: 'API Keys', to: '/api-keys', icon: Key },
      ...(import.meta.env.DEV
        ? [
            {
              id: 'dialogs',
              label: 'Dialogs',
              to: '/dev/dialogs',
              icon: LayoutGrid,
            },
          ]
        : []),
    ],
  },
];

export const ALL_NAV_ITEMS: Array<NavItem & { section: string }> = NAV_SECTIONS.flatMap(
  (section) => section.items.map((item) => ({ ...item, section: section.label })),
);

export function getBreadcrumbFor(pathname: string): { parent: string; current: string } {
  // Match longest prefix first — conversations/:id and leads/review are
  // the only two-segment routes. Detail pages fall back to the parent list.
  const match = ALL_NAV_ITEMS.find((item) =>
    item.to === '/' ? pathname === '/' : pathname === item.to || pathname.startsWith(item.to + '/'),
  );
  if (match) return { parent: match.section, current: match.label };
  return { parent: 'ChatForge', current: '' };
}
