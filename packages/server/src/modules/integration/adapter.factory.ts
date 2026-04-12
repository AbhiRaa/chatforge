import type { Platform } from '@chatforge/core';
import type { PlatformAdapter } from './platform.adapter.js';
import { WooCommerceAdapter, type WooCommerceConfig } from './woocommerce.adapter.js';
import { CustomAdapter } from './custom.adapter.js';
import { AppError } from '../../lib/errors.js';

export function createPlatformAdapter(
  platform: Platform,
  settings: Record<string, unknown>,
  tenantId: string,
): PlatformAdapter {
  switch (platform) {
    case 'WOOCOMMERCE': {
      const wooConfig = settings['woocommerce'] as WooCommerceConfig | undefined;
      if (!wooConfig) {
        throw new AppError('WooCommerce configuration is required', 400, 'WOOCOMMERCE_CONFIG_REQUIRED');
      }
      return new WooCommerceAdapter(wooConfig);
    }
    case 'SHOPIFY':
      throw new AppError(
        'Shopify integration is coming soon. Currently supported: WooCommerce.',
        400,
        'SHOPIFY_NOT_SUPPORTED',
      );
    case 'CUSTOM':
      return new CustomAdapter({ tenantId });
    default:
      throw new AppError(`Unsupported platform: ${platform}`, 400, 'UNSUPPORTED_PLATFORM');
  }
}
