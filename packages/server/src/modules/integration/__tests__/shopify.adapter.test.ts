import { describe, it, expect } from 'vitest';
import { ShopifyAdapter, NotImplementedError } from '../shopify.adapter.js';

describe('ShopifyAdapter', () => {
  const adapter = new ShopifyAdapter({
    shopDomain: 'test.myshopify.com',
    accessToken: 'test-token',
  });

  it('should throw NotImplementedError for getProducts', async () => {
    await expect(adapter.getProducts(1, 10)).rejects.toThrow(NotImplementedError);
  });

  it('should throw NotImplementedError for getProduct', async () => {
    await expect(adapter.getProduct('1')).rejects.toThrow(NotImplementedError);
  });

  it('should throw NotImplementedError for searchProducts', async () => {
    await expect(adapter.searchProducts('test')).rejects.toThrow(NotImplementedError);
  });

  it('should throw NotImplementedError for getCategories', async () => {
    await expect(adapter.getCategories()).rejects.toThrow(NotImplementedError);
  });

  it('should throw NotImplementedError for getOrder', async () => {
    await expect(adapter.getOrder('123')).rejects.toThrow(NotImplementedError);
  });

  it('should throw NotImplementedError for getOrdersByEmail', async () => {
    await expect(adapter.getOrdersByEmail('test@test.com')).rejects.toThrow(NotImplementedError);
  });

  it('should have statusCode 501', async () => {
    try {
      await adapter.getProducts(1, 10);
    } catch (err) {
      expect((err as NotImplementedError).statusCode).toBe(501);
    }
  });
});
