import { describe, it, expect, beforeEach } from 'vitest';

import type { ChatMessage, ProductCard } from '../types';
import { createMessageList } from '../ui/message-list';
import { createProductCard, createProductCardGrid } from '../ui/product-card';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeProduct(overrides: Partial<ProductCard> = {}): ProductCard {
  return {
    id: 'prod-101',
    name: 'Surgical Scissors - Sharp/Blunt 14cm',
    price: '₹450',
    image: 'https://surgicalshoppe.co.in/wp-content/uploads/scissors-1.jpg',
    url: 'https://surgicalshoppe.co.in/product/surgical-scissors-sharp-blunt-14cm/',
    sourceUrl: 'https://surgicalshoppe.co.in/product/surgical-scissors-sharp-blunt-14cm/',
    stockStatus: 'in_stock',
    ...overrides,
  };
}

function makeMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'msg-1',
    role: 'assistant',
    content: 'Here are some products I found:',
    timestamp: Date.now(),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Integration tests — product cards in message stream
// ---------------------------------------------------------------------------

describe('Product search widget integration', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  // -----------------------------------------------------------------------
  // 1. Product cards render in message stream
  // -----------------------------------------------------------------------
  describe('product cards render in message stream', () => {
    it('renders product card grid when message has products', () => {
      const products = [makeProduct()];
      const msg = makeMessage({ products });

      const messageList = createMessageList();
      document.body.appendChild(messageList.element);
      messageList.addMessage(msg);

      const grid = messageList.element.querySelector('.cf-product-grid');
      expect(grid).not.toBeNull();

      const cards = grid!.querySelectorAll('.cf-product-card');
      expect(cards.length).toBe(1);
    });

    it('does not render product grid when message has no products', () => {
      const msg = makeMessage({ products: undefined });

      const messageList = createMessageList();
      document.body.appendChild(messageList.element);
      messageList.addMessage(msg);

      const grid = messageList.element.querySelector('.cf-product-grid');
      expect(grid).toBeNull();
    });

    it('does not render product grid when products array is empty', () => {
      const msg = makeMessage({ products: [] });

      const messageList = createMessageList();
      document.body.appendChild(messageList.element);
      messageList.addMessage(msg);

      const grid = messageList.element.querySelector('.cf-product-grid');
      expect(grid).toBeNull();
    });

    it('renders message text content alongside the product grid', () => {
      const products = [makeProduct()];
      const msg = makeMessage({ content: 'Here are matching products:', products });

      const messageList = createMessageList();
      document.body.appendChild(messageList.element);
      messageList.addMessage(msg);

      const bubble = messageList.element.querySelector('.cf-message-bubble');
      expect(bubble).not.toBeNull();
      expect(bubble!.textContent).toContain('Here are matching products:');

      const grid = messageList.element.querySelector('.cf-product-grid');
      expect(grid).not.toBeNull();
    });
  });

  // -----------------------------------------------------------------------
  // 2. Multiple products render as grid
  // -----------------------------------------------------------------------
  describe('multiple products render as grid', () => {
    it('renders all products as individual cards inside a grid container', () => {
      const products = [
        makeProduct({ id: 'p1', name: 'Surgical Scissors' }),
        makeProduct({ id: 'p2', name: 'Surgical Gloves' }),
        makeProduct({ id: 'p3', name: 'Digital Thermometer' }),
      ];
      const msg = makeMessage({ products });

      const messageList = createMessageList();
      document.body.appendChild(messageList.element);
      messageList.addMessage(msg);

      const grid = messageList.element.querySelector('.cf-product-grid');
      expect(grid).not.toBeNull();
      expect(grid!.children.length).toBe(3);

      // Each child should be a product card
      Array.from(grid!.children).forEach((child) => {
        expect(child.className).toBe('cf-product-card');
      });
    });

    it('renders five product cards for a full search result set', () => {
      const products = Array.from({ length: 5 }, (_, i) =>
        makeProduct({ id: `prod-${i}`, name: `Product ${i + 1}` }),
      );
      const msg = makeMessage({ products });

      const messageList = createMessageList();
      document.body.appendChild(messageList.element);
      messageList.addMessage(msg);

      const cards = messageList.element.querySelectorAll('.cf-product-card');
      expect(cards.length).toBe(5);
    });

    it('grid container uses createProductCardGrid with correct class', () => {
      const products = [makeProduct(), makeProduct({ id: 'p2' })];
      const { element } = createProductCardGrid(products, '#009688');

      expect(element.className).toBe('cf-product-grid');
      expect(element.children.length).toBe(2);
    });
  });

  // -----------------------------------------------------------------------
  // 3. Product data displays correctly
  // -----------------------------------------------------------------------
  describe('product data displays correctly', () => {
    it('displays product name in the card', () => {
      const product = makeProduct({ name: 'Disposable Surgical Gloves - Medium' });
      const { element } = createProductCard(product, '#009688');

      const nameEl = element.querySelector('.cf-product-name') as HTMLElement;
      expect(nameEl.textContent).toBe('Disposable Surgical Gloves - Medium');
    });

    it('displays product price', () => {
      const product = makeProduct({ price: '₹1,250' });
      const { element } = createProductCard(product, '#009688');

      const priceEl = element.querySelector('.cf-product-price') as HTMLElement;
      expect(priceEl.textContent).toBe('₹1,250');
    });

    it('displays sale price with original price strikethrough', () => {
      const product = makeProduct({
        price: '₹500',
        salePrice: '₹450',
        regularPrice: '₹500',
      });
      const { element } = createProductCard(product, '#009688');

      const saleEl = element.querySelector('.cf-product-price-sale') as HTMLElement;
      const regularEl = element.querySelector('.cf-product-price-regular') as HTMLElement;
      expect(saleEl.textContent).toBe('₹450');
      expect(regularEl.textContent).toBe('₹500');
    });

    it('displays product image with correct src and alt attributes', () => {
      const product = makeProduct({
        name: 'Gloves',
        image: 'https://cdn.example.com/gloves.jpg',
      });
      const { element } = createProductCard(product, '#009688');

      const img = element.querySelector('img.cf-product-img') as HTMLImageElement;
      expect(img).not.toBeNull();
      expect(img.src).toBe('https://cdn.example.com/gloves.jpg');
      expect(img.alt).toBe('Gloves');
    });

    it('View Details link points to product URL', () => {
      const product = makeProduct({
        url: 'https://surgicalshoppe.co.in/product/surgical-scissors-sharp-blunt-14cm/',
      });
      const { element } = createProductCard(product, '#009688');

      const viewLink = element.querySelector('.cf-product-view') as HTMLAnchorElement;
      expect(viewLink.href).toBe(
        'https://surgicalshoppe.co.in/product/surgical-scissors-sharp-blunt-14cm/',
      );
      expect(viewLink.target).toBe('_blank');
      expect(viewLink.rel).toBe('noopener noreferrer');
    });

    // TODO-CARD-ADD-TO-CART — Add to Cart anchor was removed.
    // Single CTA per card (View Details). OOS state still indicated
    // via the stock badge.
    it('renders only View Details CTA — no Add to Cart anchor', () => {
      const product = makeProduct();
      const { element } = createProductCard(product, '#009688');

      expect(element.querySelector('.cf-product-atc')).toBeNull();
      expect(element.querySelector('.cf-product-view')).not.toBeNull();
    });

    it('displays in-stock badge for available products', () => {
      const product = makeProduct({ stockStatus: 'in_stock' });
      const { element } = createProductCard(product, '#009688');

      const badge = element.querySelector('.cf-product-stock') as HTMLElement;
      expect(badge.textContent).toBe('In Stock');
      expect(badge.classList.contains('cf-product-stock-in')).toBe(true);
    });

    it('displays out-of-stock badge (CTA stays uniform — OOS lives on the badge)', () => {
      const product = makeProduct({ stockStatus: 'out_of_stock' });
      const { element } = createProductCard(product, '#009688');

      const badge = element.querySelector('.cf-product-stock') as HTMLElement;
      expect(badge.textContent).toBe('Out of Stock');
      expect(badge.classList.contains('cf-product-stock-out')).toBe(true);

      // View Details still active for OOS items — visitor can read
      // more, request notification, etc. on the shop page.
      const viewLink = element.querySelector('.cf-product-view') as HTMLAnchorElement;
      expect(viewLink.hasAttribute('href')).toBe(true);
      expect(viewLink.textContent).toBe('View Details');
    });

    it('renders product data end-to-end from message through to the DOM', () => {
      const products: ProductCard[] = [
        {
          id: 'prod-scissors',
          name: 'Surgical Scissors - Sharp/Blunt 14cm',
          price: '₹500',
          salePrice: '₹450',
          regularPrice: '₹500',
          image: 'https://surgicalshoppe.co.in/wp-content/uploads/scissors-1.jpg',
          url: 'https://surgicalshoppe.co.in/product/surgical-scissors-sharp-blunt-14cm/',
          stockStatus: 'in_stock',
        },
      ];
      const msg = makeMessage({ content: 'Found these results:', products });

      const messageList = createMessageList();
      document.body.appendChild(messageList.element);
      messageList.addMessage(msg);

      // Verify full card structure in message context
      const card = messageList.element.querySelector('.cf-product-card') as HTMLElement;
      expect(card).not.toBeNull();

      const name = card.querySelector('.cf-product-name') as HTMLElement;
      expect(name.textContent).toBe('Surgical Scissors - Sharp/Blunt 14cm');

      const salePrice = card.querySelector('.cf-product-price-sale') as HTMLElement;
      expect(salePrice.textContent).toBe('₹450');

      const img = card.querySelector('img.cf-product-img') as HTMLImageElement;
      expect(img.src).toBe('https://surgicalshoppe.co.in/wp-content/uploads/scissors-1.jpg');

      const stockBadge = card.querySelector('.cf-product-stock') as HTMLElement;
      expect(stockBadge.textContent).toBe('In Stock');
    });
  });

  // -----------------------------------------------------------------------
  // 4. Tenant theming
  // -----------------------------------------------------------------------
  describe('tenant theming', () => {
    it('applies primary color as CSS variable on View Details button', () => {
      // Tenant theming continues to flow through --cf-btn-color on
      // the (now sole) CTA. Renamed from the Add-to-Cart-era test
      // (TODO-CARD-ADD-TO-CART).
      const product = makeProduct();
      const { element } = createProductCard(product, '#E91E63');

      const viewBtn = element.querySelector('.cf-product-view') as HTMLElement;
      expect(viewBtn.style.getPropertyValue('--cf-btn-color')).toBe('#E91E63');
    });

    it('message list uses var(--cf-primary) as default color for product grid', () => {
      const products = [makeProduct()];
      const msg = makeMessage({ products });

      const messageList = createMessageList();
      document.body.appendChild(messageList.element);
      messageList.addMessage(msg);

      const viewBtn = messageList.element.querySelector('.cf-product-view') as HTMLElement;
      expect(viewBtn.style.getPropertyValue('--cf-btn-color')).toBe('var(--cf-primary)');
    });

    it('different tenants can have different primary colors applied', () => {
      const product = makeProduct();

      const tenantA = createProductCard(product, '#009688');
      const tenantB = createProductCard(product, '#FF5722');

      const btnA = tenantA.element.querySelector('.cf-product-view') as HTMLElement;
      const btnB = tenantB.element.querySelector('.cf-product-view') as HTMLElement;

      expect(btnA.style.getPropertyValue('--cf-btn-color')).toBe('#009688');
      expect(btnB.style.getPropertyValue('--cf-btn-color')).toBe('#FF5722');
    });
  });

  // -----------------------------------------------------------------------
  // 5. Missing data handling
  // -----------------------------------------------------------------------
  describe('missing data handling', () => {
    it('renders placeholder when product image is missing', () => {
      const product = makeProduct({ image: undefined });
      const { element } = createProductCard(product, '#009688');

      const placeholder = element.querySelector('.cf-product-img-placeholder');
      expect(placeholder).not.toBeNull();
      expect(element.querySelector('img')).toBeNull();
    });

    it('renders card without stock badge when stockStatus is missing', () => {
      const product = makeProduct({ stockStatus: undefined });
      const { element } = createProductCard(product, '#009688');

      expect(element.querySelector('.cf-product-stock')).toBeNull();
      // Card should still render without errors
      expect(element.querySelector('.cf-product-name')).not.toBeNull();
      expect(element.querySelector('.cf-product-price')).not.toBeNull();
    });

    it('renders card with only required fields (no image, no sale price, no stock)', () => {
      const minimal: ProductCard = {
        id: 'prod-minimal',
        name: 'Basic Widget',
        price: '₹100',
        url: 'https://example.com/widget',
      };
      const { element } = createProductCard(minimal, '#009688');

      expect(element.querySelector('.cf-product-name')!.textContent).toBe('Basic Widget');
      expect(element.querySelector('.cf-product-price')!.textContent).toBe('₹100');
      expect(element.querySelector('.cf-product-img-placeholder')).not.toBeNull();
      expect(element.querySelector('.cf-product-stock')).toBeNull();
      expect(element.querySelector('.cf-product-price-sale')).toBeNull();
    });

    it('renders a grid with mixed complete and minimal products without errors', () => {
      const products: ProductCard[] = [
        makeProduct({
          id: 'full',
          name: 'Full Product',
          image: 'https://cdn.example.com/img.jpg',
          salePrice: '₹400',
          regularPrice: '₹500',
          stockStatus: 'in_stock',
        }),
        {
          id: 'minimal',
          name: 'Minimal Product',
          price: '₹50',
          url: 'https://example.com/minimal',
        },
        makeProduct({
          id: 'no-image',
          name: 'No Image Product',
          image: undefined,
          stockStatus: 'out_of_stock',
        }),
      ];

      const { element } = createProductCardGrid(products, '#009688');

      expect(element.children.length).toBe(3);

      // First card has image
      const firstImg = element.children[0]!.querySelector('img.cf-product-img');
      expect(firstImg).not.toBeNull();

      // Second card has placeholder
      const secondPlaceholder = element.children[1]!.querySelector('.cf-product-img-placeholder');
      expect(secondPlaceholder).not.toBeNull();

      // Third card also has placeholder and out-of-stock badge
      const thirdPlaceholder = element.children[2]!.querySelector('.cf-product-img-placeholder');
      expect(thirdPlaceholder).not.toBeNull();
      const thirdBadge = element.children[2]!.querySelector('.cf-product-stock-out');
      expect(thirdBadge).not.toBeNull();
    });

    it('renders a message with products containing missing optional fields in the message stream', () => {
      const products: ProductCard[] = [
        {
          id: 'prod-bare',
          name: 'Bare Bones Product',
          price: '₹25',
          url: 'https://example.com/bare',
        },
      ];
      const msg = makeMessage({ products });

      const messageList = createMessageList();
      document.body.appendChild(messageList.element);
      messageList.addMessage(msg);

      const card = messageList.element.querySelector('.cf-product-card');
      expect(card).not.toBeNull();
      expect(card!.querySelector('.cf-product-name')!.textContent).toBe('Bare Bones Product');
      expect(card!.querySelector('.cf-product-img-placeholder')).not.toBeNull();
    });
  });

  // -----------------------------------------------------------------------
  // 6. TODO-262-WIDGET-RENDER — streaming SSE products → grid attached.
  //
  // The streaming flow goes updateStreamingMessage(content) repeatedly,
  // then finishStreaming(messageId, products?). Phase 1 found the cards
  // never rendered because the controller's products SSE chunk reached
  // the widget but had nowhere to land. Commit 1 wired finishStreaming
  // to take an optional products array and append the grid mirroring
  // the addMessage layout. These tests assert the wire.
  // -----------------------------------------------------------------------
  describe('streaming SSE products → grid attached (TODO-262-WIDGET-RENDER)', () => {
    it('finishStreaming appends product grid between bubble and timestamp', () => {
      const messageList = createMessageList();
      document.body.appendChild(messageList.element);

      // Simulate a few token chunks streaming in.
      messageList.updateStreamingMessage('Here are our');
      messageList.updateStreamingMessage('Here are our stethoscopes');

      // Stream ends — products array passed in.
      messageList.finishStreaming('msg-router-1', [makeProduct()]);

      const wrapper = messageList.element.querySelector('.cf-message-assistant')!;
      expect(wrapper).not.toBeNull();
      const grid = wrapper.querySelector('.cf-product-grid');
      expect(grid).not.toBeNull();

      // Layout invariant: bubble before grid before timestamp.
      const bubble = wrapper.querySelector('.cf-message-bubble');
      const time = wrapper.querySelector('.cf-message-time');
      const children = Array.from(wrapper.children);
      expect(children.indexOf(bubble!)).toBeLessThan(children.indexOf(grid!));
      expect(children.indexOf(grid!)).toBeLessThan(children.indexOf(time!));
    });

    it('finishStreaming without products renders bubble only — no empty grid', () => {
      const messageList = createMessageList();
      document.body.appendChild(messageList.element);

      messageList.updateStreamingMessage('Just text, no products.');
      messageList.finishStreaming('msg-text-only-1');

      const wrapper = messageList.element.querySelector('.cf-message-assistant')!;
      expect(wrapper).not.toBeNull();
      expect(wrapper.querySelector('.cf-message-bubble')).not.toBeNull();
      // No empty grid — the `if (products && length > 0)` guard prevents
      // a ghost cf-product-grid div from appearing on text-only replies
      // (e.g., the empty-result fallback "We don't have any X above ₹Y").
      expect(wrapper.querySelector('.cf-product-grid')).toBeNull();
    });

    it('finishStreaming with empty products array renders bubble only', () => {
      const messageList = createMessageList();
      document.body.appendChild(messageList.element);

      messageList.updateStreamingMessage('Stream content');
      messageList.finishStreaming('msg-empty-1', []);

      const wrapper = messageList.element.querySelector('.cf-message-assistant')!;
      expect(wrapper.querySelector('.cf-product-grid')).toBeNull();
    });

    it('multiple streaming updates render all cards once finishStreaming fires', () => {
      const messageList = createMessageList();
      document.body.appendChild(messageList.element);

      messageList.updateStreamingMessage('Showing 3 of 8.');
      messageList.finishStreaming('msg-multi-1', [
        makeProduct({ id: 'p1', name: 'Cardio I' }),
        makeProduct({ id: 'p2', name: 'Cardio II' }),
        makeProduct({ id: 'p3', name: 'Cardio III' }),
      ]);

      const cards = messageList.element.querySelectorAll('.cf-product-card');
      expect(cards.length).toBe(3);
      const names = Array.from(cards).map(
        (c) => c.querySelector('.cf-product-name')!.textContent,
      );
      expect(names).toEqual(['Cardio I', 'Cardio II', 'Cardio III']);
    });

    it('embed-sort RAG path: same wire contract → cards render via shared finishStreaming hook', async () => {
      // Per Phase 1 §7, the embed-sort path emits the same SSE
      // products frame as the structured-query router. One widget
      // capture point fixes both. This test documents that intent —
      // the message and product set look like an embed-sort fire
      // ("I need a stethoscope for cardiology"), but the widget code
      // path being exercised is identical to the router test above.
      const { normalizeServerProducts } = await import('../widget');
      const wirePayload = [
        {
          id: 'embed-sort-p1',
          name: 'Littmann Cardiology IV',
          price: '24500',
          description: 'For cardiology auscultation',
          image: 'https://cdn.example.com/lit-cardio.jpg',
          url: 'https://shop.example.com/lit-cardio',
          sourceUrl: 'https://shop.example.com/lit-cardio',
          stockStatus: 'in_stock',
        },
      ];
      const cards = normalizeServerProducts(wirePayload);

      const messageList = createMessageList();
      document.body.appendChild(messageList.element);

      messageList.updateStreamingMessage(
        'For cardiology auscultation, the Littmann Cardiology IV is a popular choice.',
      );
      messageList.finishStreaming('msg-embed-sort-1', cards);

      const grid = messageList.element.querySelector('.cf-product-grid');
      expect(grid).not.toBeNull();
      const cardName = grid!.querySelector('.cf-product-name');
      expect(cardName!.textContent).toBe('Littmann Cardiology IV');
    });
  });

  // -----------------------------------------------------------------------
  // 7. TODO-262-WIDGET-RENDER — wire-shape normalizer.
  // -----------------------------------------------------------------------
  describe('normalizeServerProducts wire→render mapping', () => {
    it('coerces null price to empty string and omits missing optionals', async () => {
      const { normalizeServerProducts } = await import('../widget');
      const cards = normalizeServerProducts([
        {
          id: 'p-null-price',
          name: 'Mystery',
          price: null,
          image: null,
          url: '',
          stockStatus: null,
        },
      ]);
      expect(cards).toHaveLength(1);
      expect(cards[0]!.price).toBe('');
      expect(cards[0]!.image).toBeUndefined();
      expect(cards[0]!.sourceUrl).toBeUndefined();
      expect(cards[0]!.stockStatus).toBeUndefined();
    });

    it('passes through valid stockStatus and drops unknown values', async () => {
      const { normalizeServerProducts } = await import('../widget');
      const cards = normalizeServerProducts([
        { id: 'a', name: 'A', price: '100', image: null, url: '', stockStatus: 'in_stock' },
        { id: 'b', name: 'B', price: '100', image: null, url: '', stockStatus: 'out_of_stock' },
        { id: 'c', name: 'C', price: '100', image: null, url: '', stockStatus: 'on_backorder' },
        // Unknown WC native value — drop rather than mis-render.
        { id: 'd', name: 'D', price: '100', image: null, url: '', stockStatus: 'instock' },
      ]);
      expect(cards[0]!.stockStatus).toBe('in_stock');
      expect(cards[1]!.stockStatus).toBe('out_of_stock');
      expect(cards[2]!.stockStatus).toBe('on_backorder');
      expect(cards[3]!.stockStatus).toBeUndefined();
    });

    it('preserves sourceUrl when distinct from url', async () => {
      const { normalizeServerProducts } = await import('../widget');
      const cards = normalizeServerProducts([
        {
          id: 'p',
          name: 'Test',
          price: '500',
          image: null,
          url: 'https://shop/p',
          sourceUrl: 'https://shop/p?utm=cf',
          stockStatus: null,
        },
      ]);
      expect(cards[0]!.url).toBe('https://shop/p');
      expect(cards[0]!.sourceUrl).toBe('https://shop/p?utm=cf');
    });
  });
});
