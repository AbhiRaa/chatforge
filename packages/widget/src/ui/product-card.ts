import type { ProductCard } from '../types';

export function createProductCards(products: ProductCard[]): HTMLElement {
  const container = document.createElement('div');
  container.className = 'cf-products';

  for (const product of products) {
    const card = document.createElement('div');
    card.className = 'cf-product-card';

    const imgHtml = product.image
      ? `<img class="cf-product-img" src="${encodeURI(product.image)}" alt="${escapeAttr(product.name)}" loading="lazy" />`
      : `<div class="cf-product-img"></div>`;

    card.innerHTML = `
      ${imgHtml}
      <div class="cf-product-body">
        <div class="cf-product-name" title="${escapeAttr(product.name)}">${escapeText(product.name)}</div>
        <div class="cf-product-price">${escapeText(product.price)}</div>
        <a class="cf-product-link" href="${encodeURI(product.url)}" target="_blank" rel="noopener noreferrer">View Product</a>
      </div>
    `;

    container.appendChild(card);
  }

  return container;
}

function escapeText(text: string): string {
  const el = document.createElement('span');
  el.textContent = text;
  return el.innerHTML;
}

function escapeAttr(text: string): string {
  return text.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
