import type { ProductCard } from '../types';

export function createProductCard(
  product: ProductCard,
  primaryColor: string,
): { element: HTMLElement } {
  const card = document.createElement('div');
  card.className = 'cf-product-card';

  // Image or placeholder
  if (product.image) {
    const img = document.createElement('img');
    img.className = 'cf-product-img';
    img.src = product.image;
    img.alt = product.name;
    img.loading = 'lazy';
    img.onerror = () => {
      img.replaceWith(createImagePlaceholder());
    };
    card.appendChild(img);
  } else {
    card.appendChild(createImagePlaceholder());
  }

  const body = document.createElement('div');
  body.className = 'cf-product-body';

  // Product name
  const name = document.createElement('div');
  name.className = 'cf-product-name';
  name.textContent = product.name;
  name.title = product.name;
  body.appendChild(name);

  // Price area
  const priceContainer = document.createElement('div');
  priceContainer.className = 'cf-product-price';

  if (product.salePrice) {
    const saleSpan = document.createElement('span');
    saleSpan.className = 'cf-product-price-sale';
    saleSpan.textContent = product.salePrice;

    const regularSpan = document.createElement('span');
    regularSpan.className = 'cf-product-price-regular';
    regularSpan.textContent = product.regularPrice ?? product.price;

    priceContainer.appendChild(saleSpan);
    priceContainer.appendChild(document.createTextNode(' '));
    priceContainer.appendChild(regularSpan);
  } else {
    priceContainer.textContent = product.price;
  }

  body.appendChild(priceContainer);

  // Stock status badge
  if (product.stockStatus) {
    const badge = document.createElement('span');
    badge.className = 'cf-product-stock';

    switch (product.stockStatus) {
      case 'in_stock':
        badge.classList.add('cf-product-stock-in');
        badge.textContent = 'In Stock';
        break;
      case 'out_of_stock':
        badge.classList.add('cf-product-stock-out');
        badge.textContent = 'Out of Stock';
        break;
      case 'on_backorder':
        badge.classList.add('cf-product-stock-backorder');
        badge.textContent = 'Backorder';
        break;
    }

    body.appendChild(badge);
  }

  // Actions
  const actions = document.createElement('div');
  actions.className = 'cf-product-actions';

  const cartUrl = product.sourceUrl ?? product.url;
  const addToCart = document.createElement('a');
  addToCart.className = 'cf-product-atc';
  if (/^https?:\/\//i.test(cartUrl)) {
    addToCart.href = cartUrl;
  }
  addToCart.target = '_blank';
  addToCart.rel = 'noopener noreferrer';
  addToCart.textContent = 'Add to Cart';
  addToCart.style.setProperty('--cf-btn-color', primaryColor);

  if (product.stockStatus === 'out_of_stock') {
    addToCart.classList.add('cf-product-atc-disabled');
    addToCart.textContent = 'Unavailable';
    addToCart.removeAttribute('href');
    addToCart.setAttribute('aria-disabled', 'true');
  }

  actions.appendChild(addToCart);

  const viewLink = document.createElement('a');
  viewLink.className = 'cf-product-view';
  if (/^https?:\/\//i.test(product.url)) {
    viewLink.href = product.url;
  }
  viewLink.target = '_blank';
  viewLink.rel = 'noopener noreferrer';
  viewLink.textContent = 'View Details';
  actions.appendChild(viewLink);

  body.appendChild(actions);
  card.appendChild(body);

  return { element: card };
}

export function createProductCardGrid(
  products: ProductCard[],
  primaryColor: string,
): { element: HTMLElement } {
  const grid = document.createElement('div');
  grid.className = 'cf-product-grid';

  for (const product of products) {
    const { element } = createProductCard(product, primaryColor);
    grid.appendChild(element);
  }

  return { element: grid };
}

function createImagePlaceholder(): HTMLElement {
  const placeholder = document.createElement('div');
  placeholder.className = 'cf-product-img cf-product-img-placeholder';
  placeholder.setAttribute('aria-hidden', 'true');

  // Simple SVG package icon
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '32');
  svg.setAttribute('height', '32');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z');
  svg.appendChild(path);

  const line1 = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  line1.setAttribute('points', '3.27 6.96 12 12.01 20.73 6.96');
  svg.appendChild(line1);

  const line2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  line2.setAttribute('x1', '12');
  line2.setAttribute('y1', '22.08');
  line2.setAttribute('x2', '12');
  line2.setAttribute('y2', '12');
  svg.appendChild(line2);

  placeholder.appendChild(svg);
  return placeholder;
}
