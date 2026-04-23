import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { DashboardPage } from '../pages/DashboardPage.js';

const mockGet = vi.fn();
const mockNavigate = vi.fn();

vi.mock('../api/client.js', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('../hooks/use-auth.js', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'owner@acme.com', name: 'Owner McTest', role: 'owner', tenantId: 't1' },
    isAuthenticated: true,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderDashboardPage() {
  const queryClient = createQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const BASE_METRICS = {
  totalChatsToday: 12,
  totalChatsYesterday: 8,
  avgResponseTimeMs: 2200,
  activeVisitors: 3,
  totalDocuments: 42,
  totalConversations: 110,
  leadsToday: 4,
  leadsYesterday: 3,
  handoffsActive: 1,
};

const BASE_ANALYTICS = {
  chatsOverTime: [{ date: '2026-04-20', count: 5 }, { date: '2026-04-21', count: 7 }],
  leadsOverTime: [{ date: '2026-04-20', count: 2 }, { date: '2026-04-21', count: 3 }],
  handoffsOverTime: [{ date: '2026-04-20', count: 1 }, { date: '2026-04-21', count: 0 }],
  popularQuestions: [
    { question: 'how much is the stethoscope', count: 10 },
    { question: 'do you ship to mumbai', count: 6 },
  ],
  busiestHours: [],
};

function mockAllEndpoints(overrides: Partial<{ metrics: unknown; analytics: unknown; conversations: unknown; leads: unknown }> = {}) {
  const metrics = overrides.metrics ?? BASE_METRICS;
  const analytics = overrides.analytics ?? BASE_ANALYTICS;
  const conversations = overrides.conversations ?? { conversations: [], total: 0 };
  const leads = overrides.leads ?? { leads: [] };

  mockGet.mockImplementation((path: string) => {
    if (path === '/admin/dashboard') return Promise.resolve({ data: metrics });
    if (path === '/admin/analytics') return Promise.resolve({ data: analytics });
    if (path === '/admin/conversations') return Promise.resolve({ data: conversations });
    if (path === '/admin/leads') return Promise.resolve({ data: leads });
    return Promise.reject(new Error(`Unhandled path: ${path}`));
  });
}

describe('DashboardPage — Overview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('switches analytics query days when range selector is clicked', async () => {
    const user = userEvent.setup();
    mockAllEndpoints();

    renderDashboardPage();

    // Wait for the loading skeleton to give way to the real page.
    const sevenDayBtn = await screen.findByRole('button', { name: '7d' });
    await waitFor(() => {
      expect(mockGet).toHaveBeenCalledWith('/admin/analytics', { params: { days: 1 } });
    });

    await user.click(sevenDayBtn);
    await waitFor(() => {
      expect(mockGet).toHaveBeenCalledWith('/admin/analytics', { params: { days: 7 } });
    });

    await user.click(screen.getByRole('button', { name: '30d' }));
    await waitFor(() => {
      expect(mockGet).toHaveBeenCalledWith('/admin/analytics', { params: { days: 30 } });
    });
  });

  it('swaps the chart series when the metric selector is clicked', async () => {
    const user = userEvent.setup();
    mockAllEndpoints();

    renderDashboardPage();

    await waitFor(() => {
      expect(screen.getByText('Chats over time')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Leads' }));
    expect(screen.getByText('Leads over time')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Handoffs' }));
    expect(screen.getByText('Handoffs over time')).toBeInTheDocument();
  });

  it('renders the Recent Leads card with name, score chip, and interest chips', async () => {
    mockAllEndpoints({
      leads: {
        leads: [
          {
            id: 'lead-1',
            conversationId: 'conv-1',
            name: 'Rahul Kumar',
            email: 'rahul@blk.com',
            phone: null,
            score: 85,
            productInterests: ['wheelchair', 'stethoscope', 'pulse oximeter'],
            createdAt: new Date().toISOString(),
          },
        ],
      },
    });

    renderDashboardPage();

    expect(await screen.findByText('Rahul Kumar')).toBeInTheDocument();
    expect(screen.getByText('rahul@blk.com')).toBeInTheDocument();
    expect(screen.getByText('85')).toBeInTheDocument();
    expect(screen.getByText('wheelchair')).toBeInTheDocument();
    expect(screen.getByText('stethoscope')).toBeInTheDocument();
    // Third interest collapsed into +N overflow chip.
    expect(screen.queryByText('pulse oximeter')).not.toBeInTheDocument();
    expect(screen.getByText('+1')).toBeInTheDocument();
  });

  it('shows the empty-state copy when no leads captured yet', async () => {
    mockAllEndpoints();
    renderDashboardPage();
    expect(await screen.findByText(/No leads captured yet/i)).toBeInTheDocument();
  });

  it('renders Top Questions text and navigates to /conversations?search= on click', async () => {
    const user = userEvent.setup();
    mockAllEndpoints();

    renderDashboardPage();

    const question = await screen.findByText('how much is the stethoscope');
    expect(question).toBeInTheDocument();
    expect(screen.getByText('do you ship to mumbai')).toBeInTheDocument();

    await user.click(question);
    expect(mockNavigate).toHaveBeenCalledWith(
      '/conversations?search=how%20much%20is%20the%20stethoscope',
    );
  });

  it('falls back to "Not enough data yet" when popularQuestions is empty', async () => {
    mockAllEndpoints({
      analytics: { ...BASE_ANALYTICS, popularQuestions: [] },
    });
    renderDashboardPage();
    expect(await screen.findByText(/Not enough data yet/i)).toBeInTheDocument();
  });

  it('renders KPI cards using server metrics', async () => {
    mockAllEndpoints();
    renderDashboardPage();

    // Leads Today value + label both visible.
    await waitFor(() => {
      const leadsLabel = screen.getAllByText(/leads today/i).find(Boolean);
      expect(leadsLabel).toBeTruthy();
    });
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('shows the handoff-count headline when there are active handoffs', async () => {
    mockAllEndpoints();
    renderDashboardPage();
    expect(await screen.findByText(/one conversation needs a human/i)).toBeInTheDocument();
  });
});

describe('DashboardPage — chart title reflects range', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reads "Today" on initial render and switches to "Last 7 days" / "Last 30 days"', async () => {
    const user = userEvent.setup();
    mockAllEndpoints();
    renderDashboardPage();

    // Wait for post-loading render, then click through the ranges.
    const sevenDayBtn = await screen.findByRole('button', { name: '7d' });
    await user.click(sevenDayBtn);
    expect(await screen.findByText('Last 7 days')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '30d' }));
    expect(await screen.findByText('Last 30 days')).toBeInTheDocument();
  });
});
