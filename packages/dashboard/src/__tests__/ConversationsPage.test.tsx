import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ConversationsPage } from '../pages/ConversationsPage.js';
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

function renderConversationsPage() {
  const queryClient = createQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter>
          <ConversationsPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function conversationsResponse(overrides: Array<Record<string, unknown>> = []) {
  const base = [
    {
      id: 'conv-1',
      visitorId: 'visitor-abcdef12',
      startedAt: new Date().toISOString(),
      endedAt: null,
      durationMs: null,
      messageCount: 5,
      lastMessage: 'Do you ship internationally?',
      needsHuman: false,
      hasLead: false,
      leadId: null,
      email: null,
    },
    {
      id: 'conv-2',
      visitorId: 'visitor-99887766',
      startedAt: new Date().toISOString(),
      endedAt: null,
      durationMs: null,
      messageCount: 3,
      lastMessage: 'Thanks for your help!',
      needsHuman: true,
      hasLead: true,
      leadId: 'lead-99',
      email: 'help@example.com',
    },
  ];
  const merged = overrides.length > 0 ? overrides : base;
  return {
    data: {
      conversations: merged,
      total: merged.length,
      counts: {
        total: merged.length,
        active: merged.length,
        ended: 0,
        handoff: merged.filter((c) => c['needsHuman']).length,
        withLead: merged.filter((c) => c['hasLead']).length,
      },
    },
  };
}

describe('ConversationsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders conversation list', async () => {
    mockGet.mockResolvedValueOnce(conversationsResponse());

    renderConversationsPage();

    await waitFor(() => {
      expect(screen.getByText('Do you ship internationally?')).toBeInTheDocument();
    });
    expect(screen.getByText('Thanks for your help!')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('shows empty state', async () => {
    mockGet.mockResolvedValueOnce({
      data: { conversations: [], total: 0, counts: { total: 0, active: 0, ended: 0, handoff: 0, withLead: 0 } },
    });

    renderConversationsPage();

    await waitFor(() => {
      expect(screen.getByText(/No conversations match/i)).toBeInTheDocument();
    });
  });

  it('search input filters conversations', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue({
      data: { conversations: [], total: 0, counts: { total: 0, active: 0, ended: 0, handoff: 0, withLead: 0 } },
    });

    renderConversationsPage();

    await waitFor(() => {
      expect(screen.getByText(/No conversations match/i)).toBeInTheDocument();
    });

    const searchInput = screen.getByPlaceholderText(/search by visitor/i);
    await user.type(searchInput, 'visitor-abc');

    await waitFor(() => {
      expect(mockGet).toHaveBeenCalledWith('/admin/conversations', expect.objectContaining({
        params: expect.objectContaining({ search: 'visitor-abc' }),
      }));
    });
  });

  it('renders lead email under visitor shortId when present', async () => {
    mockGet.mockResolvedValueOnce(conversationsResponse());

    renderConversationsPage();

    expect(await screen.findByText('help@example.com')).toBeInTheDocument();
  });

  it('toggles per-row checkbox and surfaces the selection toolbar', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue(conversationsResponse());

    renderConversationsPage();

    await waitFor(() => {
      expect(screen.getByText('Do you ship internationally?')).toBeInTheDocument();
    });

    const rowCheckboxes = screen.getAllByLabelText(/Select conversation/i);
    await user.click(rowCheckboxes[0]!);

    // Export-selected button is visible only when selection is non-empty.
    expect(
      await screen.findByRole('button', { name: /Export selected/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();

    // Clear resets selection — button disappears.
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByRole('button', { name: /Export selected/i })).not.toBeInTheDocument();
  });

  it('select-all toggles every current-page row', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue(conversationsResponse());

    renderConversationsPage();

    await waitFor(() => {
      expect(screen.getByText('Do you ship internationally?')).toBeInTheDocument();
    });

    const selectAll = screen.getByLabelText(/Select all conversations on this page/i);
    await user.click(selectAll);

    // After select-all, every per-row checkbox should be checked.
    const rowCheckboxes = screen.getAllByLabelText(/Select conversation/i) as HTMLInputElement[];
    expect(rowCheckboxes.length).toBeGreaterThan(0);
    for (const cb of rowCheckboxes) {
      expect(cb.checked).toBe(true);
    }
    // And the Export-selected toolbar button is visible.
    expect(
      await screen.findByRole('button', { name: /Export selected/i }),
    ).toBeInTheDocument();
  });

  it('Filter popover writes status + flag into the query params', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue(conversationsResponse());

    renderConversationsPage();

    await waitFor(() => {
      expect(screen.getByText('Do you ship internationally?')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Filter/i }));

    const statusSelect = screen.getByLabelText('Status');
    await user.selectOptions(statusSelect, 'active');

    const flagSelect = screen.getByLabelText('Flag');
    await user.selectOptions(flagSelect, 'handoff');

    await waitFor(() => {
      expect(mockGet).toHaveBeenCalledWith(
        '/admin/conversations',
        expect.objectContaining({
          params: expect.objectContaining({ status: 'active', handoff: 'true' }),
        }),
      );
    });
  });

  it('Export submit posts to /admin/conversations/export with current filter state', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue(conversationsResponse());
    // fetch returns a blob-like response; shape the mock to what the handler
    // reads: `{ data: Blob, headers: { 'content-disposition', 'x-row-count' } }`.
    mockPost.mockResolvedValue({
      data: new Blob(['id,visitorId\n'], { type: 'text/csv' }),
      headers: {
        'content-disposition': 'attachment; filename="conversations-2026-04-24.csv"',
        'x-row-count': '2',
      },
    });

    // jsdom stubs createObjectURL/revokeObjectURL.
    const createObjectURL = vi.fn(() => 'blob:mock');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(globalThis.URL, 'createObjectURL', { value: createObjectURL });
    Object.defineProperty(globalThis.URL, 'revokeObjectURL', { value: revokeObjectURL });

    renderConversationsPage();

    await waitFor(() => {
      expect(screen.getByText('Do you ship internationally?')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Export CSV/i }));
    const startBtn = await screen.findByRole('button', { name: /Start export/i });
    await user.click(startBtn);

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        '/admin/conversations/export',
        expect.objectContaining({
          format: 'csv',
          range: '30d',
          include: expect.objectContaining({ messages: true, visitor: true }),
        }),
        expect.objectContaining({ responseType: 'blob' }),
      );
    });
    expect(createObjectURL).toHaveBeenCalled();
  });
});
