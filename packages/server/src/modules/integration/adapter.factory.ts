import type { Platform } from '@chatforge/core';
import type { PlatformAdapter } from './platform.adapter.js';
import { WooCommerceAdapter, type WooCommerceConfig } from './woocommerce.adapter.js';
import { ShopifyAdapter, type ShopifyConfig } from './shopify.adapter.js';
import { CustomAdapter } from './custom.adapter.js';

export function createPlatformAdapter(
  platform: Platform,
  settings: Record<string, unknown>,
  tenantId: string,
): PlatformAdapter {
  switch (platform) {
    case 'WOOCOMMERCE': {
      const wooConfig = settings['woocommerce'] as WooCommerceConfig | undefined;
      if (!wooConfig) {
        throw new Error('WooCommerce configuration is required');
      }
      return new WooCommerceAdapter(wooConfig);
    }
    case 'SHOPIFY': {
      const shopifyConfig = settings['shopify'] as ShopifyConfig | undefined;
      if (!shopifyConfig) {
        throw new Error('Shopify configuration is required');
      }
      return new ShopifyAdapter(shopifyConfig);
    }
    case 'CUSTOM':
      return new CustomAdapter({ tenantId });
    default:
      throw new Error(`Unsupported platform: ${platform}`);
  }
}
