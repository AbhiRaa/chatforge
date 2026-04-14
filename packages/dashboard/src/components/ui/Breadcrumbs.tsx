import { Link, useLocation } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

const routeLabels: Record<string, string> = {
  '': 'Dashboard',
  conversations: 'Conversations',
  leads: 'Leads',
  knowledge: 'Knowledge Base',
  widget: 'Widget Config',
  analytics: 'Analytics',
  usage: 'Usage',
  settings: 'Settings',
  'api-keys': 'API Keys',
  integrations: 'Integrations',
};

export function Breadcrumbs() {
  const location = useLocation();
  const segments = location.pathname.split('/').filter(Boolean);

  if (segments.length === 0) {
    return (
      <nav className="flex items-center text-sm text-gray-500">
        <span className="font-medium text-gray-900">Dashboard</span>
      </nav>
    );
  }

  const crumbs: { label: string; path: string }[] = [];
  let currentPath = '';

  for (const segment of segments) {
    currentPath += `/${segment}`;
    const label = routeLabels[segment];
    if (label) {
      crumbs.push({ label, path: currentPath });
    } else {
      // Dynamic segments like conversation IDs — show truncated
      crumbs.push({ label: segment.length > 12 ? `${segment.slice(0, 12)}…` : segment, path: currentPath });
    }
  }

  return (
    <nav className="flex items-center text-sm text-gray-500">
      <Link to="/" className="hover:text-gray-700 transition-colors">
        Dashboard
      </Link>
      {crumbs.map((crumb, idx) => (
        <span key={crumb.path} className="flex items-center">
          <ChevronRight size={14} className="mx-1.5 text-gray-300" />
          {idx === crumbs.length - 1 ? (
            <span className="font-medium text-gray-900">{crumb.label}</span>
          ) : (
            <Link to={crumb.path} className="hover:text-gray-700 transition-colors">
              {crumb.label}
            </Link>
          )}
        </span>
      ))}
    </nav>
  );
}
