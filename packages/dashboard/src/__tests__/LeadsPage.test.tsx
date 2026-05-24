import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { LeadsPage } from '../pages/LeadsPage.js';
import { ToastProvider } from '../components/ui/Toast.js';

const mockGet = vi.fn();
const mockPost = vi.fn();

vi.mock('../api/client.js', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    put: vi.fn(),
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

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => vi.fn(),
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

function renderLeadsPage() {
  const queryClient = createQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter>
          <LeadsPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function leadRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'lead-1',
    tenantId: 't1',
    conversationId: 'conv-1',
    name: 'Rahul Kumar',
    organization: null,
    email: 'rahul@example.com',
    phone: null,
    interestedProduct: null,
    type: 'contact',
    priority: 'normal',
    tags: [],
    productInterests: [],
    visitorId: null,
    source: 'chat',
    webhookStatus: 'none' as const,
    webhookRetryCount: 0,
    webhookLastError: null,
    webhookLastAttemptAt: null,
    reviewed: false,
    score: 35,
    scoreBreakdown: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function leadsResponse(leads: ReturnType<typeof leadRow>[]) {
  return {
    data: {
      leads,
      total: leads.length,
      counts: {
        total: leads.length,
        actionable: 0,
        reviewPending: 0,
        deadWebhooks: 0,
        byType: { warm: 0, contact: leads.length, customer: 0, b2b: 0, rejected: 0 },
      },
    },
  };
}

describe('LeadsPage — Interests column', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders one chip per productInterest (up to 3, +N overflow for the rest)', async () => {
    mockGet.mockResolvedValueOnce(
      leadsResponse([
        leadRow({
          id: 'lead-multi',
          productInterests: [
            'sphygmomanometer practice kit',
            'sphygmomanometer',
            'stethoscope',
            'pulse oximeter',
            'bulldog clamp',
          ],
        }),
      ]),
    );

    renderLeadsPage();

    expect(await screen.findByText('sphygmomanometer practice kit')).toBeInTheDocument();
    expect(screen.getByText('sphygmomanometer')).toBeInTheDocument();
    expect(screen.getByText('stethoscope')).toBeInTheDocument();
    // Fourth and fifth interests collapse into a +N overflow chip.
    expect(screen.queryByText('pulse oximeter')).not.toBeInTheDocument();
    expect(screen.queryByText('bulldog clamp')).not.toBeInTheDocument();
    expect(screen.getByText('+2')).toBeInTheDocument();
  });

  it('renders a single chip when the lead has exactly one interest', async () => {
    mockGet.mockResolvedValueOnce(
      leadsResponse([leadRow({ id: 'lead-solo', productInterests: ['wheelchair'] })]),
    );

    renderLeadsPage();

    const chip = await screen.findByText('wheelchair');
    expect(chip).toBeInTheDocument();
    expect(chip).toHaveClass('chip');
  });

  it('renders signal tag pills alongside interest chips', async () => {
    mockGet.mockResolvedValueOnce(
      leadsResponse([
        leadRow({
          id: 'lead-tagged',
          productInterests: ['stethoscope'],
          tags: ['bulk_inquiry', 'exit_intent', 'out_of_stock'],
        }),
      ]),
    );

    renderLeadsPage();

    await screen.findByText('stethoscope');
    expect(screen.getByText('Bulk inquiry')).toBeInTheDocument();
    expect(screen.getByText('Exit intent')).toBeInTheDocument();
    expect(screen.getByText('Out of stock')).toBeInTheDocument();
  });

  it('renders em-dash when both productInterests and tags are empty', async () => {
    mockGet.mockResolvedValueOnce(
      leadsResponse([leadRow({ id: 'lead-empty', productInterests: [], tags: [] })]),
    );

    const { container } = renderLeadsPage();

    await screen.findByText('Rahul Kumar');
    // Interest cell is the 3rd td; assert it renders the em-dash placeholder.
    const row = container.querySelector('tbody tr') as HTMLElement | null;
    expect(row).not.toBeNull();
    const cells = within(row as HTMLElement).getAllByRole('cell');
    expect(cells[2]).toHaveTextContent('—');
  });

  it('falls back to interestedProduct when productInterests is empty', async () => {
    mockGet.mockResolvedValueOnce(
      leadsResponse([
        leadRow({
          id: 'lead-fallback',
          productInterests: [],
          interestedProduct: 'cardiac monitor',
        }),
      ]),
    );

    renderLeadsPage();

    const chip = await screen.findByText('cardiac monitor');
    expect(chip).toHaveClass('chip');
  });

  it('leaves Type, Priority, and Source chips unchanged', async () => {
    mockGet.mockResolvedValueOnce(
      leadsResponse([
        leadRow({
          id: 'lead-adjacent',
          productInterests: ['stethoscope'],
          type: 'contact',
          priority: 'normal',
          source: 'chat',
        }),
      ]),
    );

    renderLeadsPage();

    await screen.findByText('stethoscope');
    // Type and Priority still render as chips (adjacent cells); this guards
    // against regressions from the Interests-column rewrite.
    expect(screen.getByText('contact')).toBeInTheDocument();
    expect(screen.getByText('normal')).toBeInTheDocument();
  });
});

describe('LeadsPage — selection + export', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('toggling row checkbox flips Export button label', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue(
      leadsResponse([leadRow({ id: 'l1', name: 'Rahul' }), leadRow({ id: 'l2', name: 'Anurag' })]),
    );

    renderLeadsPage();

    // Wait for data to render (row checkboxes don't exist until then).
    await screen.findByText('Rahul');
    expect(screen.getByRole('button', { name: /Export CSV/i })).toBeInTheDocument();

    const rowCheckboxes = screen.getAllByLabelText(/Select lead/i);
    await user.click(rowCheckboxes[0]!);

    expect(
      await screen.findByRole('button', { name: /Export selected/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Export CSV/i })).not.toBeInTheDocument();
  });

  it('Clear resets selection and hides the toolbar', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue(leadsResponse([leadRow(), leadRow({ id: 'l2' })]));

    renderLeadsPage();

    const rowCheckboxes = await screen.findAllByLabelText(/Select lead/i);
    await user.click(rowCheckboxes[0]!);

    await user.click(await screen.findByRole('button', { name: /Clear/ }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Clear/ })).not.toBeInTheDocument();
    });
  });

  it('Export submit posts to /admin/leads/export with filter payload', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue(leadsResponse([leadRow()]));
    mockPost.mockResolvedValue({
      data: new Blob(['id\n'], { type: 'text/csv' }),
      headers: {
        'content-disposition': 'attachment; filename="leads-2026-04-24.csv"',
        'x-row-count': '1',
      },
    });

    const createObjectURL = vi.fn(() => 'blob:mock');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(globalThis.URL, 'createObjectURL', { value: createObjectURL });
    Object.defineProperty(globalThis.URL, 'revokeObjectURL', { value: revokeObjectURL });

    renderLeadsPage();

    await screen.findByText('Rahul Kumar');
    await user.click(screen.getByRole('button', { name: /Export CSV/i }));
    await user.click(await screen.findByRole('button', { name: /Start export/i }));

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        '/admin/leads/export',
        expect.objectContaining({
          format: 'csv',
          include: expect.objectContaining({ contact: true, interests: true }),
        }),
        expect.objectContaining({ responseType: 'blob' }),
      );
    });
    expect(createObjectURL).toHaveBeenCalled();
  });
});

describe('LeadsPage — filter chips in header', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('Priority chip sets priority query param; clicking again clears it', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue(leadsResponse([leadRow()]));

    renderLeadsPage();

    await screen.findByText('Rahul Kumar');
    await user.click(screen.getByRole('button', { name: 'Urgent' }));

    await waitFor(() => {
      const params = (
        mockGet.mock.calls[mockGet.mock.calls.length - 1]![1] as {
          params: Record<string, unknown>;
        }
      ).params;
      expect(params['priority']).toBe('urgent');
    });

    await user.click(screen.getByRole('button', { name: 'Urgent' }));
    await waitFor(() => {
      const params = (
        mockGet.mock.calls[mockGet.mock.calls.length - 1]![1] as {
          params: Record<string, unknown>;
        }
      ).params;
      expect(params['priority']).toBeUndefined();
    });
  });

  it('Actionable KPI click adds minScore=50 and surfaces a dismissible pill', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue(leadsResponse([leadRow()]));

    renderLeadsPage();

    await screen.findByText('Rahul Kumar');
    // KPI tiles render as role=button via onClick; the Actionable tile's
    // accessible name starts with "Actionable".
    // KPI labels are rendered lowercase in the DOM; CSS uppercase is purely
    // visual. textContent returns the raw "Actionable" / "Hot (80+)" text.
    const actionableTile = screen
      .getAllByRole('button')
      .find((b) => b.textContent?.startsWith('Actionable'));
    expect(actionableTile).toBeTruthy();
    await user.click(actionableTile!);

    await waitFor(() => {
      const params = (
        mockGet.mock.calls[mockGet.mock.calls.length - 1]![1] as {
          params: Record<string, unknown>;
        }
      ).params;
      expect(params['minScore']).toBe(50);
    });

    // Dismissible pill is visible; × clears the filter.
    expect(screen.getByLabelText(/Active score filter/i)).toBeInTheDocument();
    await user.click(screen.getByLabelText(/Clear score filter/i));

    await waitFor(() => {
      const params = (
        mockGet.mock.calls[mockGet.mock.calls.length - 1]![1] as {
          params: Record<string, unknown>;
        }
      ).params;
      expect(params['minScore']).toBeUndefined();
    });
  });

  it('Hot KPI click adds minScore=70 and sorts by score desc', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue(leadsResponse([leadRow()]));

    renderLeadsPage();

    await screen.findByText('Rahul Kumar');
    const hotTile = screen
      .getAllByRole('button')
      .find((b) => b.textContent?.startsWith('Hot'));
    expect(hotTile).toBeTruthy();
    await user.click(hotTile!);

    await waitFor(() => {
      const params = (
        mockGet.mock.calls[mockGet.mock.calls.length - 1]![1] as {
          params: Record<string, unknown>;
        }
      ).params;
      expect(params['minScore']).toBe(70);
      expect(params['sortBy']).toBe('score');
      expect(params['sortOrder']).toBe('desc');
    });
  });

  it('Webhook Dead chip sets webhookStatus=dead', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue(leadsResponse([leadRow()]));

    renderLeadsPage();

    await screen.findByText('Rahul Kumar');
    await user.click(screen.getByRole('button', { name: 'Dead' }));

    await waitFor(() => {
      const params = (
        mockGet.mock.calls[mockGet.mock.calls.length - 1]![1] as {
          params: Record<string, unknown>;
        }
      ).params;
      expect(params['webhookStatus']).toBe('dead');
    });
  });
});

describe('LeadsPage — sortable columns', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('default sort is createdAt desc; clicking Score switches to score desc; clicking again flips asc', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue(leadsResponse([leadRow()]));

    renderLeadsPage();

    await screen.findByText('Rahul Kumar');

    // Initial render: default sort is most-recent-first.
    const initialParams = (
      mockGet.mock.calls[mockGet.mock.calls.length - 1]![1] as {
        params: Record<string, unknown>;
      }
    ).params;
    expect(initialParams['sortBy']).toBe('createdAt');
    expect(initialParams['sortOrder']).toBe('desc');

    // SortHeader's accessible name is the exact uppercased column label
    // ("SCORE"). Use ^…$ anchors to avoid matching the KPI tile's subtitle
    // "≥ 80 score".
    const scoreHeader = screen.getByRole('button', { name: /^score$/i });

    await user.click(scoreHeader);
    await waitFor(() => {
      const params = (
        mockGet.mock.calls[mockGet.mock.calls.length - 1]![1] as {
          params: Record<string, unknown>;
        }
      ).params;
      expect(params['sortBy']).toBe('score');
      expect(params['sortOrder']).toBe('desc');
    });

    await user.click(scoreHeader);
    await waitFor(() => {
      const params = (
        mockGet.mock.calls[mockGet.mock.calls.length - 1]![1] as {
          params: Record<string, unknown>;
        }
      ).params;
      expect(params['sortOrder']).toBe('asc');
    });
  });
});

describe('LeadsPage — URL search seed', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('pre-fills the search input from ?search=', async () => {
    mockGet.mockResolvedValue(leadsResponse([]));

    const queryClient = createQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/leads?search=wheelchair']}>
            <LeadsPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );

    const searchInput = (await screen.findByPlaceholderText(/Search leads/i)) as HTMLInputElement;
    expect(searchInput.value).toBe('wheelchair');
    await waitFor(() => {
      const params = (
        mockGet.mock.calls[mockGet.mock.calls.length - 1]![1] as {
          params: Record<string, unknown>;
        }
      ).params;
      expect(params['search']).toBe('wheelchair');
    });
  });
});
