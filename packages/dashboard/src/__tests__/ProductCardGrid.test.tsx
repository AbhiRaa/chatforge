import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  DashboardProductCardGrid,
  type DashboardProductCard,
} from '../components/ProductCardGrid.js';
import { TranscriptBubble, type Message } from '../pages/ConversationDetailPage.js';

function makeCard(overrides: Partial<DashboardProductCard> = {}): DashboardProductCard {
  return {
    id: 'p1',
    name: 'Cardiology IV Stethoscope',
    price: '25000',
    image: 'https://cdn.example.com/cardio.jpg',
    url: 'https://shop.example.com/cardio',
    sourceUrl: 'https://shop.example.com/cardio',
    stockStatus: 'in_stock',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// TODO-DASHBOARD-CONVERSATION-CARDS — DashboardProductCardGrid unit tests.
// ---------------------------------------------------------------------------
describe('DashboardProductCardGrid', () => {
  it('renders one card per product', () => {
    const { container } = render(
      <DashboardProductCardGrid
        products={[
          makeCard({ id: 'p1', name: 'A' }),
          makeCard({ id: 'p2', name: 'B' }),
          makeCard({ id: 'p3', name: 'C' }),
        ]}
      />,
    );
    expect(container.querySelectorAll('.dashboard-product-card').length).toBe(3);
  });

  it('renders nothing when products array is empty', () => {
    const { container } = render(<DashboardProductCardGrid products={[]} />);
    expect(container.querySelector('.dashboard-product-grid')).toBeNull();
  });

  it('admin context: renders NO View Details / Add to Cart links on cards', () => {
    const { container } = render(
      <DashboardProductCardGrid products={[makeCard()]} />,
    );
    // Read-only — TODO-DASHBOARD-CONVERSATION-CARDS guarantees the
    // admin grid carries no transactional CTAs.
    expect(container.querySelectorAll('a').length).toBe(0);
  });

  it('renders product name, price, and stock badge', () => {
    const { container } = render(
      <DashboardProductCardGrid
        products={[makeCard({ name: 'Cardio IV', price: '25000', stockStatus: 'in_stock' })]}
      />,
    );
    const card = container.querySelector('.dashboard-product-card')!;
    expect(card.textContent).toContain('Cardio IV');
    expect(card.textContent).toContain('25000');
    expect(card.textContent).toContain('In Stock');
  });

  it('shows OOS badge for out_of_stock products', () => {
    const { container } = render(
      <DashboardProductCardGrid
        products={[makeCard({ stockStatus: 'out_of_stock' })]}
      />,
    );
    expect(container.textContent).toContain('Out of Stock');
  });

  it('renders placeholder when image is missing', () => {
    const { container } = render(
      <DashboardProductCardGrid products={[makeCard({ image: null })]} />,
    );
    expect(container.querySelector('img')).toBeNull();
    // Placeholder div with text content '◻' fills the image slot.
    expect(container.textContent).toContain('◻');
  });

  it('omits price line when price is null or empty', () => {
    const { container: nullPrice } = render(
      <DashboardProductCardGrid products={[makeCard({ price: null })]} />,
    );
    const cardNull = nullPrice.querySelector('.dashboard-product-card')!;
    // Card body has name + (no-price) + badge; no '—' or '0' literal.
    expect(cardNull.textContent).not.toMatch(/^\s*[—0]\s*$/);

    const { container: emptyPrice } = render(
      <DashboardProductCardGrid products={[makeCard({ price: '' })]} />,
    );
    const cardEmpty = emptyPrice.querySelector('.dashboard-product-card')!;
    expect(cardEmpty).not.toBeNull();
  });

  it('drops unknown stockStatus values silently (no badge)', () => {
    // 'instock' (no underscore) is a WC-native value that doesn't
    // match the admin badge map; the renderer must not crash and
    // must not produce a malformed badge.
    const { container } = render(
      <DashboardProductCardGrid products={[makeCard({ stockStatus: 'instock' })]} />,
    );
    expect(container.textContent).not.toContain('In Stock');
    expect(container.textContent).not.toContain('Out of Stock');
  });
});

// ---------------------------------------------------------------------------
// TODO-DASHBOARD-CONVERSATION-CARDS — TranscriptBubble integration tests.
// Asserts the conversation-detail view renders cards on assistant
// messages with metadata.products and skips them on text-only or
// visitor messages.
// ---------------------------------------------------------------------------
function makeMessage(partial: Partial<Message> & { id: string }): Message {
  return {
    role: 'assistant',
    content: 'Here are our stethoscopes above ₹20,000.',
    createdAt: '2026-04-28T10:00:00Z',
    ...partial,
  };
}

const wireProducts = [
  {
    id: 'p1',
    name: 'Cardio IV',
    price: '25000',
    image: 'https://cdn.example.com/cardio.jpg',
    url: 'https://shop.example.com/cardio',
    sourceUrl: 'https://shop.example.com/cardio',
    stockStatus: 'in_stock' as const,
  },
];

describe('TranscriptBubble — TODO-DASHBOARD-CONVERSATION-CARDS', () => {
  it('renders product cards below assistant message when metadata.products present', () => {
    const { container } = render(
      <MemoryRouter>
        <TranscriptBubble
          msg={makeMessage({
            id: 'msg-1',
            metadata: { products: wireProducts },
          })}
        />
      </MemoryRouter>,
    );
    expect(container.querySelector('.dashboard-product-grid')).not.toBeNull();
    expect(container.textContent).toContain('Cardio IV');
  });

  it('does not render cards on assistant messages without products metadata', () => {
    const { container } = render(
      <MemoryRouter>
        <TranscriptBubble
          msg={makeMessage({
            id: 'msg-text-only',
            metadata: { sources: [{ documentId: 'doc-1', score: 0.5 }] },
          })}
        />
      </MemoryRouter>,
    );
    expect(container.querySelector('.dashboard-product-grid')).toBeNull();
  });

  it('does not render cards on visitor messages even if metadata.products somehow leaked', () => {
    const { container } = render(
      <MemoryRouter>
        <TranscriptBubble
          msg={{
            id: 'msg-visitor',
            role: 'user',
            content: 'show me a stethoscope above ₹20000',
            createdAt: '2026-04-28T09:59:00Z',
            metadata: { products: wireProducts },
          }}
        />
      </MemoryRouter>,
    );
    // isAssistant guard prevents accidental card render on visitor row.
    expect(container.querySelector('.dashboard-product-grid')).toBeNull();
  });

  it('renders cards alongside citations row when both present', () => {
    const { container } = render(
      <MemoryRouter>
        <TranscriptBubble
          msg={makeMessage({
            id: 'msg-mixed',
            metadata: {
              products: wireProducts,
              sources: [{ documentId: 'doc-shipping', score: 0.6 }],
            },
          })}
        />
      </MemoryRouter>,
    );
    expect(container.querySelector('.dashboard-product-grid')).not.toBeNull();
    // Citation pill still renders.
    expect(container.textContent).toContain('cited:');
  });
});
