import pino from 'pino';

import type { ShipmentTracking } from '@chatforge/core';

import { decrypt, isEncrypted } from '../../lib/encryption.js';

import type { ShippingProvider } from './shipping-provider.js';

const logger = pino({ name: 'nimbuspost-adapter' });

export interface NimbusPostConfig {
  /** Tenant that owns this integration — the cache key, so one tenant's shipment map can never be served to another. */
  tenantId: string;
  /** Static NimbusPost API key, sent as the `NP-API-KEY` header. May be AES-encrypted at rest. */
  apiKey: string;
  /** Override for tests. Defaults to the production NimbusPost base URL. */
  baseUrl?: string;
}

/** Shipment row from `GET /shipments` and the body of `GET /shipments/track/{id}`. */
interface NimbusShipment {
  id: string;
  order_number: string;
  awb_number: string;
  rto_awb?: string;
  courier_name: string;
  status: string;
  rto_status?: string;
  edd?: string;
  delivered_date?: string;
}

interface NimbusListResponse {
  status: boolean;
  count?: number;
  data?: NimbusShipment[];
}

interface NimbusTrackResponse {
  status: boolean;
  data?: NimbusShipment & {
    history?: Array<{
      status_code?: string;
      location?: string;
      event_time?: string;
      message?: string;
    }>;
  };
}

const DEFAULT_BASE_URL = 'https://ship.nimbuspost.com/api';
const PAGE_SIZE = 50;
// Recent orders (the ones customers ask about) sit on the first page or two;
// cap the scan so a lookup for a long-archived order can't fan out forever.
const MAX_PAGES = 4;
const MAP_CACHE_TTL_MS = 5 * 60 * 1000;
// Bound the cache so a large tenant count can't grow it unbounded; evict the
// oldest entry once full (entries are cheap to rebuild on the next lookup).
const MAX_CACHED_TENANTS = 200;

/**
 * Per-TENANT cache of order_number → shipment id. NimbusPost exposes no
 * server-side filter (search/order_number/awb params are all ignored), so we
 * page `/shipments` and match client-side; caching the map avoids re-paging on
 * every chat turn.
 *
 * Keyed by tenantId — NOT the API key. Keying by the API key would let two
 * tenants who happen to share a NimbusPost account (agency/reseller setups)
 * cross-read each other's shipments out of one cache entry; tenantId keeps the
 * partition hard regardless of credential reuse.
 */
const shipmentMapCache = new Map<string, { at: number; map: Map<string, string> }>();

/**
 * NimbusPost logistics adapter (static-API-key / "old API" flavour).
 *
 * Flow: order number → find the shipment whose `order_number` matches (paging
 * the shipments list) → `GET /shipments/track/{id}` for the AWB + live scan
 * history → map into the shared `ShipmentTracking` shape the chat already
 * renders. Orders NimbusPost still marks `new` (created, no movement yet) are
 * treated as "no tracking" so we don't show an empty shipment block.
 */
export class NimbusPostAdapter implements ShippingProvider {
  private readonly tenantId: string;
  private readonly rawApiKey: string;
  private resolvedApiKey: string | null = null;
  private readonly baseUrl: string;

  constructor(config: NimbusPostConfig) {
    // Decryption is deferred to first use (see apiKey()) so a bad ciphertext
    // surfaces inside the API call path — where attachTrackingAndFormat's
    // try/catch turns it into graceful degradation — rather than throwing from
    // the constructor (which runs outside that guard).
    this.tenantId = config.tenantId;
    this.rawApiKey = config.apiKey;
    this.baseUrl = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
  }

  async trackByOrderId(orderNumber: string): Promise<ShipmentTracking | null> {
    const shipmentId = await this.findShipmentId(orderNumber);
    if (!shipmentId) return null;

    const detail = await this.fetchTrack(shipmentId);
    if (!detail) return null;

    return this.mapTracking(detail);
  }

  /** Lazily decrypt the API key, logging (with tenantId) and rethrowing on failure. */
  private apiKey(): string {
    if (this.resolvedApiKey !== null) return this.resolvedApiKey;
    try {
      this.resolvedApiKey = isEncrypted(this.rawApiKey)
        ? decrypt(this.rawApiKey)
        : this.rawApiKey;
    } catch (err) {
      logger.error(
        { tenantId: this.tenantId, err: err instanceof Error ? err.message : String(err) },
        'nimbuspost.adapter.key_decrypt_failed',
      );
      throw err;
    }
    return this.resolvedApiKey;
  }

  private headers(): Record<string, string> {
    return { 'NP-API-KEY': this.apiKey() };
  }

  private async findShipmentId(orderNumber: string): Promise<string | null> {
    const cached = shipmentMapCache.get(this.tenantId);
    if (cached && Date.now() - cached.at < MAP_CACHE_TTL_MS) {
      // Trust the snapshot for the TTL window — don't re-page on a miss. A
      // just-dispatched order surfaces within MAP_CACHE_TTL_MS; in exchange we
      // never fan out a full page scan per missing-order lookup.
      return cached.map.get(orderNumber) ?? null;
    }

    const map = new Map<string, string>();
    for (let page = 1; page <= MAX_PAGES; page++) {
      const res = await fetch(`${this.baseUrl}/shipments?page=${page}`, {
        headers: this.headers(),
      });
      if (!res.ok) break;

      const body = (await res.json()) as NimbusListResponse;
      const items = body.data ?? [];
      for (const s of items) {
        if (s.order_number && s.id && !map.has(s.order_number)) {
          map.set(s.order_number, s.id);
        }
      }
      if (map.has(orderNumber)) break; // found it — no need to page further
      if (items.length < PAGE_SIZE) break; // last page
    }

    // Bound the cache: evict the oldest tenant entry before inserting a new one.
    if (shipmentMapCache.size >= MAX_CACHED_TENANTS && !shipmentMapCache.has(this.tenantId)) {
      const oldest = shipmentMapCache.keys().next().value;
      if (oldest !== undefined) shipmentMapCache.delete(oldest);
    }
    shipmentMapCache.set(this.tenantId, { at: Date.now(), map });
    return map.get(orderNumber) ?? null;
  }

  private async fetchTrack(shipmentId: string): Promise<NimbusTrackResponse['data'] | null> {
    const res = await fetch(
      `${this.baseUrl}/shipments/track/${encodeURIComponent(shipmentId)}`,
      { headers: this.headers() },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as NimbusTrackResponse;
    return body.status && body.data ? body.data : null;
  }

  private mapTracking(s: NonNullable<NimbusTrackResponse['data']>): ShipmentTracking | null {
    // `new` = pushed to NimbusPost but no AWB/movement yet → nothing useful to
    // show; let the order summary's status line speak instead.
    if (!s.awb_number || s.status === 'new') return null;

    const history = s.history ?? [];
    const latest = history[0];
    const isRto = !!s.rto_status && s.rto_status.toLowerCase() !== 'no';

    // Full journey, most-recent first, with a readable message + ISO timestamp.
    const events = history
      .filter((h) => h.message)
      .map((h) => ({
        message: h.message!,
        ...(h.location ? { location: h.location } : {}),
        ...(h.event_time ? { timestamp: unixToIso(h.event_time) } : {}),
      }));

    return {
      trackingNumber: isRto && s.rto_awb ? s.rto_awb : s.awb_number,
      carrier: s.courier_name || 'Courier',
      status: friendlyNimbusStatus(isRto ? s.rto_status! : s.status),
      ...(s.edd ? { estimatedDelivery: formatNimbusDate(s.edd) } : {}),
      ...(latest?.location ? { currentLocation: latest.location } : {}),
      ...(latest?.event_time ? { lastUpdate: unixToIso(latest.event_time) } : {}),
      events,
    };
  }
}

/** Map NimbusPost's lowercase status to a customer-facing label. */
function friendlyNimbusStatus(status: string): string {
  switch (status.toLowerCase()) {
    case 'booked':
      return 'Booked — awaiting pickup';
    case 'pending pickup':
      return 'Awaiting courier pickup';
    case 'in transit':
      return 'In transit';
    case 'out for delivery':
      return 'Out for delivery';
    case 'delivered':
      return 'Delivered';
    case 'cancelled':
      return 'Cancelled';
    case 'rto':
    case 'rto delivered':
    case 'rto in transit':
      return 'Returning to sender';
    default:
      return status
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
  }
}

/** NimbusPost EDD comes as "2026-05-31"; render "31 May 2026". */
function formatNimbusDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** History event_time is a unix-seconds string; return an ISO timestamp. */
function unixToIso(unixSeconds: string): string {
  const n = Number(unixSeconds);
  return Number.isFinite(n) ? new Date(n * 1000).toISOString() : unixSeconds;
}

/** Test seam: drop the cached shipment map (otherwise it leaks across test cases). */
export function __clearNimbusShipmentCache(): void {
  shipmentMapCache.clear();
}
