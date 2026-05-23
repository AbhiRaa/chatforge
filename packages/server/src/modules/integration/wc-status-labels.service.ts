import type { Prisma } from '@prisma/client';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import { TenantService } from '../tenant/tenant.service.js';

import { WooCommerceAdapter, type WooCommerceConfig } from './woocommerce.adapter.js';

const logger = pino({ name: 'wc-status-labels' });

/** Labels older than this are re-discovered on the next order-tracking turn. */
const STALE_MS = 24 * 60 * 60 * 1000;

/**
 * In-process guard so concurrent chat turns for the same tenant don't each
 * fire a discovery refresh. Cross-process races (multiple server replicas)
 * are harmless: both write the same discovered labels — an idempotent
 * read-modify-write of a display-only field.
 */
const refreshing = new Set<string>();

/**
 * Discovers and persists a tenant's WooCommerce order-status display labels
 * (e.g. `send-for-engravi` → "Sent for Engraving") from the merchant's own
 * WC store via GET /reports/orders/totals, so order-tracking responses read
 * the merchant's real status names with zero hardcoded per-tenant mapping.
 *
 * WooCommerce-only by construction: callers only invoke this when WC
 * credentials are present (the same credential gate that enables order
 * tracking). Writes land in `tenant.config.woocommerce.statusLabels` +
 * `statusLabelsUpdatedAt`; the chat request reads them via the tenant
 * resolver (eventually consistent — picked up after the 5-min tenant-config
 * cache cycle, which is well within the labels' usefulness window).
 */
export class WcStatusLabelsService {
  /**
   * Fire-and-forget refresh, gated on staleness. No-op when the stored labels
   * are younger than 24h. Never throws — discovery failure logs a warning and
   * leaves any existing labels untouched. Safe to call on every order-tracking
   * turn; the staleness gate keeps it from hammering the WC API.
   */
  refreshIfStale(params: {
    tenantId: string;
    woocommerce: WooCommerceConfig;
    updatedAt?: string;
  }): void {
    const { tenantId, woocommerce, updatedAt } = params;

    if (typeof updatedAt === 'string') {
      const age = Date.now() - new Date(updatedAt).getTime();
      if (Number.isFinite(age) && age >= 0 && age < STALE_MS) return;
    }
    if (refreshing.has(tenantId)) return;
    refreshing.add(tenantId);

    void this.discoverAndPersist(tenantId, woocommerce).finally(() => {
      refreshing.delete(tenantId);
    });
  }

  /**
   * Forced discovery, no staleness gate, NEVER throws. Used by fire-and-forget
   * callers (onboarding, WC connect) where a discovery failure must not break
   * the surrounding operation — the staleness gate will retry on the next
   * order-tracking turn.
   */
  async discover(tenantId: string, woocommerce: WooCommerceConfig): Promise<void> {
    try {
      await this.discoverAndPersist(tenantId, woocommerce);
    } catch (error) {
      logger.warn(
        { tenantId, err: error instanceof Error ? error.message : String(error) },
        'wc_status_labels.discovery.failed',
      );
    }
  }

  /**
   * Forced discovery that PROPAGATES failure. Used by the admin "Refresh from
   * store" action so the dashboard can surface "store unreachable" rather than
   * silently returning stale labels. Returns the freshly persisted label map.
   */
  async discoverOrThrow(
    tenantId: string,
    woocommerce: WooCommerceConfig,
  ): Promise<Record<string, string>> {
    return this.discoverAndPersist(tenantId, woocommerce);
  }

  private async discoverAndPersist(
    tenantId: string,
    woocommerce: WooCommerceConfig,
  ): Promise<Record<string, string>> {
    const adapter = new WooCommerceAdapter(woocommerce);
    const statuses = await adapter.getOrderStatuses();

    const labels: Record<string, string> = {};
    for (const { slug, name } of statuses) {
      if (slug && name) labels[slug] = name;
    }
    if (Object.keys(labels).length === 0) {
      logger.warn({ tenantId }, 'wc_status_labels.discovery.empty');
      return {};
    }

    const db = getDatabase();
    const tenant = await db.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) return {};

    // Read-modify-write the JSON config, preserving every other key (incl.
    // the encrypted consumerSecret — we never touch credential fields here).
    //
    // CONCURRENCY: this read-modify-write has no row lock. It is safe ONLY
    // because the write is idempotent — WC is the source of truth, so two
    // racing writers produce the same statusLabels payload. Do NOT add a
    // non-idempotent field to this write without a $transaction + version
    // guard. The in-process `refreshing` Set dedupes within one process; it's
    // keyed by tenantId alone (a mid-flight credential rotation may skip one
    // refresh cycle — acceptable under the eventual-consistency design).
    const config = (tenant.config as Record<string, unknown> | null) ?? {};
    const woo = (config['woocommerce'] as Record<string, unknown> | undefined) ?? {};
    const nextConfig: Record<string, unknown> = {
      ...config,
      woocommerce: {
        ...woo,
        statusLabels: labels,
        statusLabelsUpdatedAt: new Date().toISOString(),
      },
    };

    await db.tenant.update({
      where: { id: tenantId },
      data: { config: nextConfig as Prisma.InputJsonValue },
    });

    // The tenant resolver caches the full tenant row (incl. config) in Redis
    // for 5 min keyed by API-key hash. Flush it so the chat path picks up the
    // new labels on the next request instead of after the TTL — onboarding and
    // credential rotation are exactly when correct labels matter most.
    await new TenantService().invalidateApiKeyCache(tenantId).catch((err) => {
      logger.warn(
        { tenantId, err: err instanceof Error ? err.message : String(err) },
        'wc_status_labels.discovery.cache_flush_failed',
      );
    });

    logger.info(
      { tenantId, count: Object.keys(labels).length },
      'wc_status_labels.discovery.persisted',
    );
    return labels;
  }
}
