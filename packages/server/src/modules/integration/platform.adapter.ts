import type { Product, Category, Order, PaginatedResult } from '@chatforge/core';

export interface SyncResult {
  created: number;
  updated: number;
  deleted: number;
}

export interface PlatformAdapter {
  getProducts(page: number, perPage: number): Promise<PaginatedResult<Product>>;
  getProduct(id: string): Promise<Product>;
  searchProducts(query: string): Promise<Product[]>;
  getCategories(): Promise<Category[]>;
  getOrder(orderId: string): Promise<Order | null>;
  getOrdersByEmail(email: string): Promise<Order[]>;
}
