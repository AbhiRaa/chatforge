import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  MessageSquare,
  BookOpen,
  Palette,
  BarChart3,
  Settings,
  Plug,
  Menu,
  X,
  Users,
  ShieldAlert,
  Key,
  Activity,
  PanelLeftClose,
  PanelLeftOpen,
  Flame,
  Timer,
} from 'lucide-react';
import { useState, useEffect } from 'react';
import { useAuth } from '../hooks/use-auth.js';
import { Breadcrumbs, ThemeToggle, UserMenu } from './ui/index.js';

function BrandMark({ showWordmark = true }: { showWordmark?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="relative w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 flex items-center justify-center animate-logo-glow shrink-0">
        <Flame
          size={18}
          className="text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.25)] animate-flame-flicker"
          strokeWidth={2.5}
          aria-hidden="true"
        />
        <span className="sr-only">ChatForge</span>
      </div>
      {showWordmark && (
        <div className="flex items-baseline tracking-tight leading-none">
          <span className="text-xl font-extrabold text-gray-900">Chat</span>
          <span className="text-xl font-extrabold bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 bg-clip-text text-transparent animate-gradient-shift">
            Forge
          </span>
        </div>
      )}
    </div>
  );
}

const SIDEBAR_KEY = 'chatforge-sidebar-collapsed';

const navSections = [
  {
    label: 'Main',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/conversations', label: 'Conversations', icon: MessageSquare },
      { to: '/leads', label: 'Leads', icon: Users },
      { to: '/leads/review', label: 'Lead Review', icon: ShieldAlert },
    ],
  },
  {
    label: 'Content',
    items: [
      { to: '/knowledge', label: 'Knowledge Base', icon: BookOpen },
      { to: '/widget', label: 'Widget Config', icon: Palette },
    ],
  },
  {
    label: 'Insights',
    items: [
      { to: '/analytics', label: 'Analytics', icon: BarChart3 },
      { to: '/usage', label: 'Usage', icon: Activity },
    ],
  },
  {
    label: 'Settings',
    items: [
      { to: '/settings', label: 'Settings', icon: Settings },
      { to: '/api-keys', label: 'API Keys', icon: Key },
      { to: '/integrations', label: 'Integrations', icon: Plug },
      { to: '/schedulers', label: 'Schedulers', icon: Timer },
    ],
  },
];

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    return localStorage.getItem(SIDEBAR_KEY) === 'true';
  });

  useEffect(() => {
    localStorage.setItem(SIDEBAR_KEY, String(collapsed));
  }, [collapsed]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="flex h-screen bg-gray-50">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 bg-white border-r border-gray-200 transform transition-all lg:static lg:z-auto flex flex-col ${
          collapsed ? 'lg:w-16' : 'lg:w-64'
        } ${sidebarOpen ? 'translate-x-0 w-64' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Logo area */}
        <div className={`flex items-center h-16 border-b border-gray-200 ${collapsed ? 'justify-center px-2' : 'justify-between px-5'}`}>
          <BrandMark showWordmark={!collapsed} />
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden text-gray-500 hover:text-gray-700"
            aria-label="Close sidebar"
          >
            <X size={20} />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-3 py-4 space-y-4 overflow-y-auto">
          {navSections.map((section) => (
            <div key={section.label}>
              {!collapsed && (
                <div className="px-3 mb-1 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                  {section.label}
                </div>
              )}
              {collapsed && <div className="mb-1" />}
              <div className="space-y-0.5">
                {section.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setSidebarOpen(false)}
                    title={collapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-lg text-sm font-medium transition-colors ${
                        collapsed ? 'justify-center px-2 py-2' : 'px-3 py-2'
                      } ${
                        isActive
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                      }`
                    }
                  >
                    <item.icon size={18} />
                    {!collapsed && item.label}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        {/* Collapse toggle (desktop only) */}
        <div className="hidden lg:block px-3 py-2 border-t border-gray-200">
          <button
            onClick={() => setCollapsed(!collapsed)}
            className={`flex items-center gap-3 w-full rounded-lg text-sm font-medium text-gray-500 hover:bg-gray-100 hover:text-gray-700 transition-colors ${
              collapsed ? 'justify-center px-2 py-2' : 'px-3 py-2'
            }`}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            {!collapsed && 'Collapse'}
          </button>
        </div>

        {/* User area (mobile/expanded only) */}
        {!collapsed && (
          <div className="p-3 border-t border-gray-200 lg:hidden">
            <div className="flex items-center gap-3 px-3 py-2 mb-2">
              <div className="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-700 font-medium text-sm">
                {user?.name?.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900 truncate">{user?.name}</p>
                <p className="text-xs text-gray-500 truncate">{user?.email}</p>
              </div>
            </div>
            <button
              onClick={handleLogout}
              className="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900 transition-colors"
            >
              Sign Out
            </button>
          </div>
        )}
      </aside>

      {/* Main content */}
      <main className="flex-1 flex flex-col min-w-0">
        {/* Mobile header */}
        <header className="flex items-center h-16 px-4 bg-white border-b border-gray-200 lg:hidden">
          <button
            onClick={() => setSidebarOpen(true)}
            className="text-gray-500 hover:text-gray-700"
            aria-label="Open sidebar"
          >
            <Menu size={24} />
          </button>
          <div className="ml-4">
            <BrandMark />
          </div>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </header>

        {/* Desktop header */}
        <header className="hidden lg:flex items-center justify-between h-16 px-6 bg-white border-b border-gray-200">
          <Breadcrumbs />
          <div className="flex items-center gap-6">
            <ThemeToggle />
            <UserMenu
              name={user?.name ?? ''}
              email={user?.email ?? ''}
              onLogout={handleLogout}
            />
          </div>
        </header>

        <div className="flex-1 overflow-auto p-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
