import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ConversationsPage } from '../pages/ConversationsPage.js';
import { ToastProvider } from '../components/ui/Toast.js';

const mockGet = vi.fn();

vi.mock('../api/client.js', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: vi.fn(),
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

describe('ConversationsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders conversation list', async () => {
    mockGet.mockResolvedValueOnce({
      data: {
        conversations: [
          {
            id: 'conv-1',
            visitorId: 'visitor-abcdef12',
            startedAt: new Date().toISOString(),
            endedAt: null,
            messageCount: 5,
            lastMessage: 'Do you ship internationally?',
          },
          {
            id: 'conv-2',
            visitorId: 'visitor-99887766',
            startedAt: new Date().toISOString(),
            endedAt: null,
            messageCount: 3,
            lastMessage: 'Thanks for your help!',
          },
        ],
        total: 2,
      },
    });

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
      data: {
        conversations: [],
        total: 0,
      },
    });

    renderConversationsPage();

    await waitFor(() => {
      expect(screen.getByText(/No conversations match/i)).toBeInTheDocument();
    });
  });

  it('search input filters conversations', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue({
      data: {
        conversations: [],
        total: 0,
      },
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
});
