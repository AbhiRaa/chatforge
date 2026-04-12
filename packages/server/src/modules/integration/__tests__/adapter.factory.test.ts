import { describe, it, expect, vi } from 'vitest';
import { createPlatformAdapter } from '../adapter.factory.js';
import { WooCommerceAdapter } from '../woocommerce.adapter.js';
import { CustomAdapter } from '../custom.adapter.js';
import { AppError } from '../../../lib/errors.js';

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

  it('should throw AppError with SHOPIFY_NOT_SUPPORTED for SHOPIFY platform', () => {
    expect(() => createPlatformAdapter('SHOPIFY', {
      shopify: {
        shopDomain: 'test.myshopify.com',
        accessToken: 'test-token',
      },
    }, 'tenant-1')).toThrow(AppError);

    try {
      createPlatformAdapter('SHOPIFY', {
        shopify: {
          shopDomain: 'test.myshopify.com',
          accessToken: 'test-token',
        },
      }, 'tenant-1');
    } catch (err) {
      const appErr = err as AppError;
      expect(appErr.message).toBe('Shopify integration is coming soon. Currently supported: WooCommerce.');
      expect(appErr.statusCode).toBe(400);
      expect(appErr.code).toBe('SHOPIFY_NOT_SUPPORTED');
    }
  });

  it('should throw AppError for SHOPIFY even without config', () => {
    expect(() => createPlatformAdapter('SHOPIFY', {}, 'tenant-1')).toThrow(
      'Shopify integration is coming soon. Currently supported: WooCommerce.',
    );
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

  it('should throw AppError for unsupported platform', () => {
    expect(() => createPlatformAdapter('UNKNOWN' as 'CUSTOM', {}, 'tenant-1')).toThrow(AppError);
  });
});
