import { describe, it, expect, vi } from 'vitest';
import { createPlatformAdapter } from '../adapter.factory.js';
import { WooCommerceAdapter } from '../woocommerce.adapter.js';
import { ShopifyAdapter } from '../shopify.adapter.js';
import { CustomAdapter } from '../custom.adapter.js';

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({}),
}));

describe('createPlatformAdapter', () => {
  it('should return WooCommerceAdapter for WOOCOMMERCE platform', () => {
    const adapter = createPlatformAdapter('WOOCOMMERCE', {
      woocommerce: {
        url: 'https://example.com',
        consumerKey: 'ck_test',
        consumerSecret: 'cs_test',
      },
    }, 'tenant-1');

    expect(adapter).toBeInstanceOf(WooCommerceAdapter);
  });

  it('should return ShopifyAdapter for SHOPIFY platform', () => {
    const adapter = createPlatformAdapter('SHOPIFY', {
      shopify: {
        shopDomain: 'test.myshopify.com',
        accessToken: 'test-token',
      },
    }, 'tenant-1');

    expect(adapter).toBeInstanceOf(ShopifyAdapter);
  });

  it('should return CustomAdapter for CUSTOM platform', () => {
    const adapter = createPlatformAdapter('CUSTOM', {}, 'tenant-1');

    expect(adapter).toBeInstanceOf(CustomAdapter);
  });

  it('should throw if WooCommerce config is missing', () => {
    expect(() => createPlatformAdapter('WOOCOMMERCE', {}, 'tenant-1')).toThrow(
      'WooCommerce configuration is required',
    );
  });

  it('should throw if Shopify config is missing', () => {
    expect(() => createPlatformAdapter('SHOPIFY', {}, 'tenant-1')).toThrow(
      'Shopify configuration is required',
    );
  });
});
