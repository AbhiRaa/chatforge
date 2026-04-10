import type { Product, Category, Order, PaginatedResult } from '@chatforge/core';
import type { PlatformAdapter } from './platform.adapter.js';

export interface ShopifyConfig {
  shopDomain: string;
  accessToken: string;
  apiVersion?: string;
}

export class NotImplementedError extends Error {
  readonly statusCode = 501;
  constructor(method: string) {
    super(`${method} is not yet implemented`);
    this.name = 'NotImplementedError';
  }
}

export class ShopifyAdapter implements PlatformAdapter {
  readonly config: ShopifyConfig;

  constructor(config: ShopifyConfig) {
    this.config = config;
  }

  async getProducts(_page: number, _perPage: number): Promise<PaginatedResult<Product>> {
    throw new NotImplementedError('ShopifyAdapter.getProducts');
  }

  async getProduct(_id: string): Promise<Product> {
    throw new NotImplementedError('ShopifyAdapter.getProduct');
  }

  async searchProducts(_query: string): Promise<Product[]> {
    throw new NotImplementedError('ShopifyAdapter.searchProducts');
  }

  async getCategories(): Promise<Category[]> {
    throw new NotImplementedError('ShopifyAdapter.getCategories');
  }

  async getOrder(_orderId: string): Promise<Order | null> {
    throw new NotImplementedError('ShopifyAdapter.getOrder');
  }

  async getOrdersByEmail(_email: string): Promise<Order[]> {
    throw new NotImplementedError('ShopifyAdapter.getOrdersByEmail');
  }
}
