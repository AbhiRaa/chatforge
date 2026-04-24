import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../hooks/use-theme.js';
import { ToastProvider } from '../components/ui/Toast.js';
import { TopBar } from '../components/layout/TopBar.js';

const mockLogout = vi.fn();
const mockNavigate = vi.fn();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('../hooks/use-auth.js', () => ({
  useAuth: () => ({
    user: {
      id: 'u1',
      email: 'avery@acme-supply.com',
      name: 'Avery Chen',
      role: 'owner',
      tenantId: 't1',
    },
    isAuthenticated: true,
    login: vi.fn(),
    register: vi.fn(),
    logout: mockLogout,
  }),
}));

function renderTopBar() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <ToastProvider>
            <TopBar />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

describe('TopBar account dropdown', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders avatar initials and keeps the dropdown closed by default', () => {
    renderTopBar();
    expect(screen.getByRole('button', { name: /open account menu/i })).toBeInTheDocument();
    expect(screen.queryByRole('menu', { name: /account/i })).not.toBeInTheDocument();
  });

  it('opens the dropdown and shows the signed-in identity when avatar is clicked', async () => {
    const user = userEvent.setup();
    renderTopBar();

    await user.click(screen.getByRole('button', { name: /open account menu/i }));

    const menu = await screen.findByRole('menu', { name: /account/i });
    expect(menu).toBeInTheDocument();
    expect(screen.getByText('Avery Chen')).toBeInTheDocument();
    expect(screen.getByText('avery@acme-supply.com')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /settings/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /sign out/i })).toBeInTheDocument();
  });

  it('calls the signout mutation, clears navigation, and routes to /login on Sign out', async () => {
    const user = userEvent.setup();
    renderTopBar();

    await user.click(screen.getByRole('button', { name: /open account menu/i }));
    await user.click(screen.getByRole('menuitem', { name: /sign out/i }));

    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('/login', { replace: true });
  });

  it('closes the dropdown when clicking outside', async () => {
    const user = userEvent.setup();
    renderTopBar();

    await user.click(screen.getByRole('button', { name: /open account menu/i }));
    await screen.findByRole('menu', { name: /account/i });

    await user.click(document.body);

    await waitFor(() => {
      expect(screen.queryByRole('menu', { name: /account/i })).not.toBeInTheDocument();
    });
  });

  it('closes the dropdown when Escape is pressed', async () => {
    const user = userEvent.setup();
    renderTopBar();

    await user.click(screen.getByRole('button', { name: /open account menu/i }));
    await screen.findByRole('menu', { name: /account/i });

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('menu', { name: /account/i })).not.toBeInTheDocument();
    });
  });
});
