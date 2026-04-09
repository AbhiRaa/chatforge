import { describe, it, expect } from 'vitest';
import { productToDocument, hashContent } from '../sync.service.js';
import type { Product } from '@chatforge/core';

const sampleProduct: Product = {
  id: '101',
  sourceId: '101',
  name: 'Surgical Scissors - Sharp/Blunt 14cm',
  slug: 'surgical-scissors',
  type: 'simple',
  description: 'High-quality stainless steel surgical scissors.',
  shortDescription: 'Sharp/Blunt surgical scissors, 14cm.',
  sku: 'SS-SB-14',
  price: 450,
  regularPrice: 500,
  salePrice: 450,
  priceHtml: '',
  onSale: true,
  stockStatus: 'in_stock',
  stockQuantity: 25,
  categories: [
    { id: '10', name: 'Surgical Instruments', slug: 'surgical-instruments' },
  ],
  images: [],
  variants: [],
  attributes: { Material: 'Stainless Steel', Length: '14cm' },
  weight: '50',
  dimensions: { length: '14', width: '5', height: '1' },
  metadata: {},
  sourceUrl: 'https://surgicalshoppe.co.in/product/surgical-scissors/',
  updatedAt: '2026-03-15T10:30:00',
};

const variableProduct: Product = {
  id: '102',
  sourceId: '102',
  name: 'Disposable Surgical Gloves',
  slug: 'disposable-surgical-gloves',
  type: 'variable',
  description: 'Latex-free powder-free surgical gloves.',
  shortDescription: 'Latex-free gloves.',
  sku: 'DSG-LF',
  price: 350,
  priceHtml: '',
  onSale: false,
  stockStatus: 'in_stock',
  stockQuantity: null,
  categories: [{ id: '20', name: 'Gloves', slug: 'gloves' }],
  images: [],
  variants: [
    {
      id: '301',
      name: 'Size: Small',
      sku: 'DSG-LF-S',
      price: 350,
      stockStatus: 'in_stock',
      stockQuantity: 100,
      attributes: { Size: 'Small' },
    },
    {
      id: '302',
      name: 'Size: Medium',
      sku: 'DSG-LF-M',
      price: 350,
      stockStatus: 'in_stock',
      stockQuantity: 150,
      attributes: { Size: 'Medium' },
    },
    {
      id: '304',
      name: 'Size: XL',
      sku: 'DSG-LF-XL',
      price: 400,
      stockStatus: 'out_of_stock',
      stockQuantity: 0,
      attributes: { Size: 'XL' },
    },
  ],
  attributes: { Size: ['Small', 'Medium', 'Large', 'XL'] },
  weight: '200',
  dimensions: { length: '', width: '', height: '' },
  metadata: {},
  sourceUrl: 'https://surgicalshoppe.co.in/product/disposable-surgical-gloves/',
};

describe('productToDocument', () => {
  it('converts a simple product to a document string', () => {
    const doc = productToDocument(sampleProduct);

    expect(doc).toContain('Product: Surgical Scissors - Sharp/Blunt 14cm');
    expect(doc).toContain('SKU: SS-SB-14');
    expect(doc).toContain('Price: ₹450');
    expect(doc).toContain('Regular Price: ₹500');
    expect(doc).toContain('Sale Price: ₹450');
    expect(doc).toContain('Availability: In Stock');
    expect(doc).toContain('Stock Quantity: 25');
    expect(doc).toContain('Categories: Surgical Instruments');
    expect(doc).toContain('Material: Stainless Steel');
    expect(doc).toContain('Weight: 50');
    expect(doc).toContain('Product URL: https://surgicalshoppe.co.in/product/surgical-scissors/');
  });

  it('includes variant information for variable products', () => {
    const doc = productToDocument(variableProduct);

    expect(doc).toContain('Variants (3):');
    expect(doc).toContain('Size: Small');
    expect(doc).toContain('₹350 (In Stock)');
    expect(doc).toContain('₹400 (Out of Stock)');
  });

  it('includes array attributes formatted correctly', () => {
    const doc = productToDocument(variableProduct);
    expect(doc).toContain('Size: Small, Medium, Large, XL');
  });

  it('handles product with no sale price', () => {
    const noSaleProduct = { ...sampleProduct, onSale: false, salePrice: undefined, regularPrice: undefined };
    const doc = productToDocument(noSaleProduct);

    expect(doc).not.toContain('Regular Price');
    expect(doc).not.toContain('Sale Price');
  });

  it('handles out of stock product', () => {
    const oosProduct = { ...sampleProduct, stockStatus: 'out_of_stock' as const, stockQuantity: 0 };
    const doc = productToDocument(oosProduct);

    expect(doc).toContain('Availability: Out of Stock');
    expect(doc).toContain('Stock Quantity: 0');
  });
});

describe('hashContent', () => {
  it('produces consistent hashes for same content', () => {
    const hash1 = hashContent('test content');
    const hash2 = hashContent('test content');
    expect(hash1).toBe(hash2);
  });

  it('produces different hashes for different content', () => {
    const hash1 = hashContent('content A');
    const hash2 = hashContent('content B');
    expect(hash1).not.toBe(hash2);
  });

  it('returns a 64-character hex string (SHA-256)', () => {
    const hash = hashContent('test');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
