import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '../components/ui/Toast.js';
import { KnowledgePage } from '../pages/KnowledgePage.js';

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockDelete = vi.fn();

vi.mock('../api/client.js', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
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

function renderKnowledgePage() {
  const queryClient = createQueryClient();
  return render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <KnowledgePage />
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('KnowledgePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders document list when data loads', async () => {
    mockGet.mockResolvedValueOnce({
      data: [
        {
          id: '1',
          type: 'FAQ',
          title: 'Shipping Policy',
          status: 'indexed',
          chunkCount: 5,
          sourceUrl: null,
          createdAt: '2024-01-01T00:00:00Z',
          updatedAt: '2024-01-02T00:00:00Z',
          hits7d: 12,
          avgConfidence7d: 0.82,
        },
        {
          id: '2',
          type: 'CUSTOM',
          title: 'Return Policy',
          status: 'pending',
          chunkCount: 3,
          sourceUrl: null,
          createdAt: '2024-01-01T00:00:00Z',
          updatedAt: '2024-01-03T00:00:00Z',
          hits7d: 0,
          avgConfidence7d: null,
        },
      ],
    });

    renderKnowledgePage();

    await waitFor(() => {
      expect(screen.getByText('Shipping Policy')).toBeInTheDocument();
    });
    expect(screen.getByText('Return Policy')).toBeInTheDocument();
    expect(screen.getAllByText('FAQ').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('indexed')).toBeInTheDocument();
    // Hit count and confidence render from server-provided fields.
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('82%')).toBeInTheDocument();
  });

  it('shows loading state', () => {
    mockGet.mockReturnValue(new Promise(() => {}));

    renderKnowledgePage();

    expect(screen.getByText('Knowledge Base')).toBeInTheDocument();
  });

  it('shows error state with ErrorBanner when API fails', async () => {
    mockGet.mockRejectedValueOnce(new Error('Network error'));

    renderKnowledgePage();

    await waitFor(() => {
      expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });

  it('opens add document form', async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValueOnce({ data: [] });

    renderKnowledgePage();

    await waitFor(() => {
      expect(screen.getByText(/No documents yet/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^add document$/i }));

    expect(screen.getByLabelText(/title/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/content/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^type$/i)).toBeInTheDocument();
  });
});
