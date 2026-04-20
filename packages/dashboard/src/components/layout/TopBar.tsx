import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, ChevronDown, Sun, Moon, Menu } from 'lucide-react';
import { useAuth } from '../../hooks/use-auth.js';
import { useTheme } from '../../hooks/use-theme.js';
import { AccountMenu } from '../ui/AccountMenu.js';
import { useToast } from '../ui/Toast.js';
import { getBreadcrumbFor } from './nav-config.js';

interface TopBarProps {
  onOpenMobileSidebar?: () => void;
}

export function TopBar({ onOpenMobileSidebar }: TopBarProps) {
  const { user, logout } = useAuth();
  const { resolved, setMode } = useTheme();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const location = useLocation();
  const { parent, current } = getBreadcrumbFor(location.pathname);

  const initials = user?.name
    ? user.name
        .split(/\s+/)
        .map((w) => w[0])
        .filter(Boolean)
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : (user?.email?.[0] ?? 'U').toUpperCase();

  const handleSignOut = () => {
    logout();
    queryClient.clear();
    toast.success('Signed out');
    navigate('/login', { replace: true });
  };

  return (
    <header className="h-14 border-b border-line bg-bg-elev flex items-center px-4 lg:px-6 gap-4 shrink-0">
      <button
        type="button"
        className="lg:hidden h-8 w-8 grid place-items-center rounded-md border border-line text-fg-muted hover:text-fg"
        onClick={onOpenMobileSidebar}
        aria-label="Open navigation"
      >
        <Menu size={16} />
      </button>

      <div className="flex items-center gap-2 text-[13px] min-w-0">
        {parent && (
          <>
            <span className="text-fg-muted truncate">{parent}</span>
            <ChevronRight size={12} className="text-fg-subtle shrink-0" />
          </>
        )}
        <span className="font-medium text-fg truncate">{current}</span>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <button
          type="button"
          className="hidden md:flex items-center gap-2 h-8 px-2.5 rounded-md border border-line text-[12.5px] text-fg-muted hover:text-fg"
        >
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-accent" />
          Production
          <ChevronDown size={12} className="text-fg-subtle" />
        </button>

        <button
          type="button"
          onClick={() => setMode(resolved === 'dark' ? 'light' : 'dark')}
          className="h-8 w-8 grid place-items-center rounded-md border border-line text-fg-muted hover:text-fg"
          aria-label="Toggle theme"
          title={resolved === 'dark' ? 'Switch to light' : 'Switch to dark'}
        >
          {resolved === 'dark' ? <Moon size={15} /> : <Sun size={15} />}
        </button>

        <AccountMenu
          name={user?.name ?? ''}
          email={user?.email ?? ''}
          role={user?.role ?? null}
          initials={initials}
          onNavigateSettings={() => navigate('/settings')}
          onSignOut={handleSignOut}
        />
      </div>
    </header>
  );
}
