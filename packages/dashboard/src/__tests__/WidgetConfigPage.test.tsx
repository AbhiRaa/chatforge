import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '../components/ui/Toast.js';
import { WidgetConfigPage } from '../pages/WidgetConfigPage.js';

const mockGet = vi.fn();
const mockPut = vi.fn();

vi.mock('../api/client.js', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    put: (...args: unknown[]) => mockPut(...args),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('../hooks/use-auth.js', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'owner@acme.com', name: 'Owner', role: 'owner', tenantId: 't1' },
    isAuthenticated: true,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  }),
}));

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderWidgetConfigPage() {
  const queryClient = createQueryClient();
  return render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <WidgetConfigPage />
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('WidgetConfigPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders all config fields', async () => {
    mockGet.mockResolvedValueOnce({
      data: {
        botName: 'Test Bot',
        companyName: 'Test Co',
        welcomeMessage: 'Hello!',
        darkMode: 'auto',
        theme: { primaryColor: '#4F46E5', borderRadius: '12px' },
        avatar: '',
        quickActions: ['Track order'],
        proactiveTrigger: { message: 'Need help?', delayMs: 5000 },
      },
    });

    renderWidgetConfigPage();

    await waitFor(() => {
      expect(screen.getByText('Branding')).toBeInTheDocument();
    });

    expect(screen.getByText('Bot Name')).toBeInTheDocument();
    expect(screen.getByText('Brand Name')).toBeInTheDocument();
    expect(screen.getByText('Welcome Message')).toBeInTheDocument();
    expect(screen.getByText('Dark Mode')).toBeInTheDocument();
    expect(screen.getByText('Primary Color')).toBeInTheDocument();
    expect(screen.getByText('Border Radius')).toBeInTheDocument();
    expect(screen.getByText('Avatar URL')).toBeInTheDocument();
    expect(screen.getByText('Quick Actions')).toBeInTheDocument();
    expect(screen.getByText('Live Preview')).toBeInTheDocument();
  });

  it('shows error state', async () => {
    mockGet.mockRejectedValueOnce(new Error('Failed to load'));

    renderWidgetConfigPage();

    await waitFor(() => {
      expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    });
    expect(screen.getByText('Widget Configuration')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });

  it('save button triggers mutation', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValueOnce({
      data: {
        botName: 'Bot',
        companyName: 'Co',
        theme: { primaryColor: '#4F46E5' },
      },
    });
    mockPut.mockResolvedValueOnce({ data: {} });

    renderWidgetConfigPage();

    await waitFor(() => {
      expect(screen.getByText('Branding')).toBeInTheDocument();
    });

    // Make a change to enable the Save button (dirty check)
    const botNameInput = screen.getByDisplayValue('Bot');
    await user.clear(botNameInput);
    await user.type(botNameInput, 'Updated Bot');

    await user.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledTimes(1);
    });
    expect(mockPut).toHaveBeenCalledWith('/admin/widget-config', expect.objectContaining({
      botName: 'Updated Bot',
    }));
  });
});
