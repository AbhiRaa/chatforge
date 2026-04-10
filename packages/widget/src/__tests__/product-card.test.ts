import { describe, it, expect } from 'vitest';
import { createProductCard, createProductCardGrid } from '../ui/product-card';
import type { ProductCard } from '../types';

function makeProduct(overrides: Partial<ProductCard> = {}): ProductCard {
  return {
    id: 'prod-1',
    name: 'Surgical Gloves Pack',
    price: '₹499',
    url: 'https://shop.example.com/products/surgical-gloves',
    ...overrides,
  };
}

describe('createProductCard', () => {
  it('creates a card element with correct structure', () => {
    const product = makeProduct({ image: 'https://cdn.example.com/gloves.jpg' });
    const { element } = createProductCard(product, '#009688');

    expect(element.className).toBe('cf-product-card');
    expect(element.querySelector('.cf-product-img')).not.toBeNull();
    expect(element.querySelector('.cf-product-name')).not.toBeNull();
    expect(element.querySelector('.cf-product-price')).not.toBeNull();
    expect(element.querySelector('.cf-product-actions')).not.toBeNull();
  });

  it('displays product name', () => {
    const product = makeProduct({ name: 'Digital Thermometer' });
    const { element } = createProductCard(product, '#009688');

    const nameEl = element.querySelector('.cf-product-name') as HTMLElement;
    expect(nameEl.textContent).toBe('Digital Thermometer');
    expect(nameEl.title).toBe('Digital Thermometer');
  });

  it('displays regular price when no sale price', () => {
    const product = makeProduct({ price: '₹1,299' });
    const { element } = createProductCard(product, '#009688');

    const priceEl = element.querySelector('.cf-product-price') as HTMLElement;
    expect(priceEl.textContent).toBe('₹1,299');
    expect(priceEl.querySelector('.cf-product-price-sale')).toBeNull();
    expect(priceEl.querySelector('.cf-product-price-regular')).toBeNull();
  });

  it('shows sale price with strikethrough original when on sale', () => {
    const product = makeProduct({
      price: '₹999',
      salePrice: '₹749',
      regularPrice: '₹999',
    });
    const { element } = createProductCard(product, '#009688');

    const saleEl = element.querySelector('.cf-product-price-sale') as HTMLElement;
    const regularEl = element.querySelector('.cf-product-price-regular') as HTMLElement;

    expect(saleEl).not.toBeNull();
    expect(saleEl.textContent).toBe('₹749');
    expect(regularEl).not.toBeNull();
    expect(regularEl.textContent).toBe('₹999');
  });

  it('falls back to price as strikethrough when salePrice exists but regularPrice does not', () => {
    const product = makeProduct({
      price: '₹999',
      salePrice: '₹749',
    });
    const { element } = createProductCard(product, '#009688');

    const regularEl = element.querySelector('.cf-product-price-regular') as HTMLElement;
    expect(regularEl.textContent).toBe('₹999');
  });

  it('renders product image', () => {
    const product = makeProduct({ image: 'https://cdn.example.com/product.jpg' });
    const { element } = createProductCard(product, '#009688');

    const img = element.querySelector('img.cf-product-img') as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.src).toBe('https://cdn.example.com/product.jpg');
    expect(img.alt).toBe('Surgical Gloves Pack');
    expect(img.loading).toBe('lazy');
  });

  it('renders placeholder when image is missing', () => {
    const product = makeProduct({ image: undefined });
    const { element } = createProductCard(product, '#009688');

    const placeholder = element.querySelector('.cf-product-img-placeholder');
    expect(placeholder).not.toBeNull();
    expect(element.querySelector('img')).toBeNull();
  });

  it('Add to Cart links to sourceUrl when available', () => {
    const product = makeProduct({
      url: 'https://shop.example.com/products/gloves',
      sourceUrl: 'https://shop.example.com/cart?add=123',
    });
    const { element } = createProductCard(product, '#009688');

    const atcLink = element.querySelector('.cf-product-atc') as HTMLAnchorElement;
    expect(atcLink.href).toBe('https://shop.example.com/cart?add=123');
    expect(atcLink.target).toBe('_blank');
    expect(atcLink.textContent).toBe('Add to Cart');
  });

  it('Add to Cart falls back to product url when sourceUrl is missing', () => {
    const product = makeProduct({ sourceUrl: undefined });
    const { element } = createProductCard(product, '#009688');

    const atcLink = element.querySelector('.cf-product-atc') as HTMLAnchorElement;
    expect(atcLink.href).toBe('https://shop.example.com/products/surgical-gloves');
  });

  it('View Details links to product url', () => {
    const product = makeProduct();
    const { element } = createProductCard(product, '#009688');

    const viewLink = element.querySelector('.cf-product-view') as HTMLAnchorElement;
    expect(viewLink.href).toBe('https://shop.example.com/products/surgical-gloves');
    expect(viewLink.target).toBe('_blank');
    expect(viewLink.textContent).toBe('View Details');
  });

  it('shows in-stock badge', () => {
    const product = makeProduct({ stockStatus: 'in_stock' });
    const { element } = createProductCard(product, '#009688');

    const badge = element.querySelector('.cf-product-stock') as HTMLElement;
    expect(badge).not.toBeNull();
    expect(badge.textContent).toBe('In Stock');
    expect(badge.classList.contains('cf-product-stock-in')).toBe(true);
  });

  it('shows out-of-stock badge and disables Add to Cart', () => {
    const product = makeProduct({ stockStatus: 'out_of_stock' });
    const { element } = createProductCard(product, '#009688');

    const badge = element.querySelector('.cf-product-stock') as HTMLElement;
    expect(badge.textContent).toBe('Out of Stock');
    expect(badge.classList.contains('cf-product-stock-out')).toBe(true);

    const atcLink = element.querySelector('.cf-product-atc') as HTMLAnchorElement;
    expect(atcLink.textContent).toBe('Unavailable');
    expect(atcLink.classList.contains('cf-product-atc-disabled')).toBe(true);
    expect(atcLink.getAttribute('aria-disabled')).toBe('true');
    expect(atcLink.hasAttribute('href')).toBe(false);
  });

  it('shows backorder badge', () => {
    const product = makeProduct({ stockStatus: 'on_backorder' });
    const { element } = createProductCard(product, '#009688');

    const badge = element.querySelector('.cf-product-stock') as HTMLElement;
    expect(badge.textContent).toBe('Backorder');
    expect(badge.classList.contains('cf-product-stock-backorder')).toBe(true);
  });

  it('does not render stock badge when stockStatus is missing', () => {
    const product = makeProduct({ stockStatus: undefined });
    const { element } = createProductCard(product, '#009688');

    expect(element.querySelector('.cf-product-stock')).toBeNull();
  });

  it('handles missing optional fields gracefully', () => {
    const product: ProductCard = {
      id: 'minimal-1',
      name: 'Basic Product',
      price: '$10',
      url: 'https://example.com/product',
    };
    const { element } = createProductCard(product, '#009688');

    expect(element.querySelector('.cf-product-name')?.textContent).toBe('Basic Product');
    expect(element.querySelector('.cf-product-price')?.textContent).toBe('$10');
    expect(element.querySelector('.cf-product-img-placeholder')).not.toBeNull();
    expect(element.querySelector('.cf-product-stock')).toBeNull();
    expect(element.querySelector('.cf-product-price-sale')).toBeNull();
  });

  it('does not set href for javascript: URLs on Add to Cart', () => {
    const product = makeProduct({
      url: 'javascript:alert(1)',
      sourceUrl: 'javascript:alert(2)',
    });
    const { element } = createProductCard(product, '#009688');

    const atcLink = element.querySelector('.cf-product-atc') as HTMLAnchorElement;
    expect(atcLink.hasAttribute('href')).toBe(false);
  });

  it('does not set href for data: URLs on View Details', () => {
    const product = makeProduct({
      url: 'data:text/html,<script>alert(1)</script>',
    });
    const { element } = createProductCard(product, '#009688');

    const viewLink = element.querySelector('.cf-product-view') as HTMLAnchorElement;
    expect(viewLink.hasAttribute('href')).toBe(false);
  });

  it('sets href for valid https URLs', () => {
    const product = makeProduct({
      url: 'https://shop.example.com/products/gloves',
      sourceUrl: 'https://shop.example.com/cart?add=123',
    });
    const { element } = createProductCard(product, '#009688');

    const atcLink = element.querySelector('.cf-product-atc') as HTMLAnchorElement;
    expect(atcLink.href).toBe('https://shop.example.com/cart?add=123');

    const viewLink = element.querySelector('.cf-product-view') as HTMLAnchorElement;
    expect(viewLink.href).toBe('https://shop.example.com/products/gloves');
  });

  it('sets href for valid http URLs', () => {
    const product = makeProduct({
      url: 'http://shop.example.com/products/gloves',
    });
    const { element } = createProductCard(product, '#009688');

    const viewLink = element.querySelector('.cf-product-view') as HTMLAnchorElement;
    expect(viewLink.href).toBe('http://shop.example.com/products/gloves');
  });
});

describe('createProductCardGrid', () => {
  it('renders multiple cards in a grid container', () => {
    const products = [
      makeProduct({ id: 'p1', name: 'Product 1' }),
      makeProduct({ id: 'p2', name: 'Product 2' }),
      makeProduct({ id: 'p3', name: 'Product 3' }),
    ];
    const { element } = createProductCardGrid(products, '#009688');

    expect(element.className).toBe('cf-product-grid');
    expect(element.children.length).toBe(3);
    expect(element.children[0]?.className).toBe('cf-product-card');
  });

  it('renders empty grid for empty array', () => {
    const { element } = createProductCardGrid([], '#009688');

    expect(element.className).toBe('cf-product-grid');
    expect(element.children.length).toBe(0);
  });

  it('renders a single card', () => {
    const products = [makeProduct()];
    const { element } = createProductCardGrid(products, '#009688');

    expect(element.children.length).toBe(1);
  });
});
