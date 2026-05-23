import type { Product, Category, Order, PaginatedResult } from '@chatforge/core';
import { decrypt, isEncrypted } from '../../lib/encryption.js';
import { validateOutboundUrlSync } from '../../lib/url-guard.js';
import type { PlatformAdapter } from './platform.adapter.js';

type LimitFunction = <T>(fn: () => T | PromiseLike<T>) => Promise<T>;
let _pLimit: ((concurrency: number) => LimitFunction) | undefined;
async function getPLimit() {
  if (!_pLimit) {
    // Dynamic import avoids TS1479 (ESM-only package in CJS module).
    // The specifier is in a variable so TypeScript doesn't analyse the target module.
    const specifier = 'p-limit';
    const mod = await (import(specifier) as Promise<{ default: (concurrency: number) => LimitFunction }>);
    _pLimit = mod.default;
  }
  return _pLimit!;
}

export interface WooCommerceConfig {
  url: string;
  consumerKey: string;
  consumerSecret: string;
  /** Max requests per second to WooCommerce API. Default: 5 */
  rateLimit?: number;
  /**
   * @deprecated Authentication always uses HTTP Basic Auth header.
   * This property is ignored and kept only for backward compatibility.
   */
  authMethod?: 'header' | 'query';
}

interface WcProduct {
  id: number;
  name: string;
  slug: string;
  type: string;
  status: string;
  description: string;
  short_description: string;
  sku: string;
  price: string;
  regular_price: string;
  sale_price: string;
  price_html: string;
  on_sale: boolean;
  stock_status: string;
  stock_quantity: number | null;
  manage_stock: boolean;
  categories: Array<{ id: number; name: string; slug: string }>;
  images: Array<{ id: number; src: string; alt: string }>;
  attributes: Array<{ id: number; name: string; options: string[] }>;
  variations: number[];
  weight: string;
  dimensions: { length: string; width: string; height: string };
  permalink: string;
  date_modified: string;
}

interface WcVariation {
  id: number;
  sku: string;
  price: string;
  regular_price: string;
  sale_price: string;
  stock_status: string;
  stock_quantity: number | null;
  attributes: Array<{ id: number; name: string; option: string }>;
}

interface WcCategory {
  id: number;
  name: string;
  slug: string;
  parent: number;
  description: string;
  count: number;
}

export interface WpPage {
  id: number;
  slug: string;
  link: string;
  status: string;
  modified: string;
  title: { rendered: string };
  content: { rendered: string };
  excerpt?: { rendered: string };
  parent?: number;
}

export interface WcPaymentGateway {
  id: string;
  title: string;
  description: string;
  method_title: string;
  method_description: string;
  enabled: boolean;
  settings?: Record<string, { id: string; label: string; value: unknown }>;
}

export interface WcShippingZone {
  id: number;
  name: string;
  order: number;
}

export interface WcShippingZoneLocation {
  code: string;
  type: 'postcode' | 'state' | 'country' | 'continent';
}

export interface WcShippingMethod {
  id: number;
  instance_id: number;
  title: string;
  order: number;
  enabled: boolean;
  method_id: string;
  method_title: string;
  method_description: string;
  settings?: Record<string, { id: string; label: string; value: unknown }>;
}

export interface WcSetting {
  id: string;
  label: string;
  description?: string;
  value: unknown;
  default?: unknown;
  tip?: string;
  type?: string;
}

export interface ShippingZoneWithDetail {
  zone: WcShippingZone;
  locations: WcShippingZoneLocation[];
  methods: WcShippingMethod[];
}

interface WcOrder {
  id: number;
  number: string;
  status: string;
  total: string;
  subtotal?: string;
  total_tax: string;
  shipping_total: string;
  discount_total: string;
  currency: string;
  payment_method_title: string;
  billing: WcAddress;
  shipping: WcAddress;
  line_items: WcLineItem[];
  date_created: string;
  date_modified: string;
  date_paid: string | null;
  tax_lines?: Array<{
    label?: string;
    rate_percent?: number | null;
    tax_total?: string;
  }>;
  meta_data: Array<{ key: string; value: string }>;
}

/** One entry from GET /wp-json/wc/v3/reports/orders/totals. */
interface WcOrderStatusTotal {
  slug: string;
  name: string;
  total: number;
}

interface WcAddress {
  first_name: string;
  last_name: string;
  company: string;
  address_1: string;
  address_2: string;
  city: string;
  state: string;
  postcode: string;
  country: string;
  phone: string;
  email?: string;
}

interface WcLineItem {
  id: number;
  product_id: number;
  name: string;
  quantity: number;
  price: number;
  total: string;
  sku: string;
  image: { src: string } | null;
  meta_data?: Array<{
    key?: string;
    value?: unknown;
    display_key?: string;
    display_value?: unknown;
  }>;
}

const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;

export class WooCommerceAdapter implements PlatformAdapter {
  private readonly siteBaseUrl: string;
  private readonly baseUrl: string;
  private readonly wpBaseUrl: string;
  private readonly authHeader: string;
  private lastRequestTime = 0;
  private readonly minRequestInterval: number;
  private _concurrencyLimit: LimitFunction | undefined;

  private async getConcurrencyLimit() {
    if (!this._concurrencyLimit) {
      const pLimit = await getPLimit();
      this._concurrencyLimit = pLimit(5);
    }
    return this._concurrencyLimit;
  }

  constructor(config: WooCommerceConfig) {
    validateOutboundUrlSync(config.url);
    this.siteBaseUrl = config.url.replace(/\/$/, '');
    this.baseUrl = `${this.siteBaseUrl}/wp-json/wc/v3`;
    this.wpBaseUrl = `${this.siteBaseUrl}/wp-json/wp/v2`;
    // Decrypt consumerSecret if stored encrypted (tenant.config).
    // Plaintext is still accepted during the rollout window so tenants whose
    // credentials have not yet been migrated keep working.
    const consumerSecret = isEncrypted(config.consumerSecret)
      ? decrypt(config.consumerSecret)
      : config.consumerSecret;
    this.authHeader =
      'Basic ' +
      Buffer.from(`${config.consumerKey}:${consumerSecret}`).toString('base64');
    this.minRequestInterval = 1000 / (config.rateLimit ?? 5);
  }

  async getProducts(page: number = 1, perPage: number = 20): Promise<PaginatedResult<Product>> {
    const response = await this.request<WcProduct[]>(
      `/products?page=${page}&per_page=${perPage}&status=publish`,
    );

    const totalStr = response.headers['x-wp-total'] ?? '0';
    const totalPagesStr = response.headers['x-wp-totalpages'] ?? '1';
    const total = parseInt(totalStr, 10);
    const totalPages = parseInt(totalPagesStr, 10);

    const limit = await this.getConcurrencyLimit();
    const products = await Promise.all(
      response.data.map((p) => limit(() => this.mapProduct(p))),
    );

    return { items: products, total, page, perPage, totalPages };
  }

  async getProduct(id: string): Promise<Product> {
    const response = await this.request<WcProduct>(`/products/${id}`);
    return this.mapProduct(response.data);
  }

  async searchProducts(query: string): Promise<Product[]> {
    const response = await this.request<WcProduct[]>(
      `/products?search=${encodeURIComponent(query)}&status=publish&per_page=20`,
    );
    const limit = await this.getConcurrencyLimit();
    return Promise.all(
      response.data.map((p) => limit(() => this.mapProduct(p))),
    );
  }

  async getCategories(): Promise<Category[]> {
    const categories: Category[] = [];
    let page = 1;
    let hasMore = true;

    while (hasMore) {
      const response = await this.request<WcCategory[]>(
        `/products/categories?page=${page}&per_page=100`,
      );
      categories.push(...response.data.map(mapCategory));

      const totalPages = parseInt(response.headers['x-wp-totalpages'] ?? '1', 10);
      hasMore = page < totalPages;
      page++;
    }

    return categories;
  }

  async getOrder(orderId: string): Promise<Order | null> {
    try {
      const response = await this.request<WcOrder>(`/orders/${orderId}`);
      return mapOrder(response.data);
    } catch (error) {
      if (error instanceof WooCommerceApiError && error.status === 404) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Enumerate the merchant's registered order statuses with their admin
   * display labels via GET /reports/orders/totals. Returns both built-in
   * (pending, processing, …) and custom statuses (e.g. `send-for-engravi`
   * → "Sent for Engraving"). Used to auto-populate the per-tenant status
   * label map so the chat surfaces human-readable statuses without any
   * hardcoded per-tenant mapping. Statuses with zero registered orders are
   * still returned by WC, so a freshly-added custom status is discoverable
   * before its first order.
   */
  async getOrderStatuses(): Promise<Array<{ slug: string; name: string }>> {
    const response = await this.request<WcOrderStatusTotal[]>('/reports/orders/totals');
    return response.data.map((s) => ({ slug: s.slug, name: s.name }));
  }

  /**
   * Identity-verified single-order lookup. Fetches the order by ID, then
   * post-filters by exact (case-insensitive, trimmed) match on the billing
   * email. Returns null on 404, missing email, or mismatch — the caller MUST
   * NOT distinguish between these cases in user-visible output, so an attacker
   * cannot probe whether a given order ID exists.
   */
  async getOrderByIdAndEmail(orderId: string, email: string): Promise<Order | null> {
    const order = await this.getOrder(orderId);
    if (!order) return null;
    const stored = (order.customerEmail ?? '').trim().toLowerCase();
    const supplied = email.trim().toLowerCase();
    if (!stored || !supplied || stored !== supplied) return null;
    return order;
  }

  async getAllProducts(): Promise<Product[]> {
    const allProducts: Product[] = [];
    let page = 1;
    let hasMore = true;

    while (hasMore) {
      const result = await this.getProducts(page, 100);
      allProducts.push(...result.items);
      hasMore = page < result.totalPages;
      page++;
    }

    return allProducts;
  }

  /**
   * Fetches all published WordPress pages via the WP REST API (public, no auth).
   * Paginates through all pages at per_page=100.
   */
  async getPages(): Promise<WpPage[]> {
    const pages: WpPage[] = [];
    let page = 1;
    let totalPages = 1;

    do {
      const response = await this.requestWp<WpPage[]>(
        `/pages?page=${page}&per_page=100&status=publish&orderby=menu_order&order=asc`,
      );
      pages.push(...response.data);
      totalPages = parseInt(response.headers['x-wp-totalpages'] ?? '1', 10);
      page++;
    } while (page <= totalPages);

    return pages;
  }

  /**
   * Fetches all WooCommerce payment gateways (enabled + disabled).
   * Callers should filter on `enabled === true` if they only want active gateways.
   * The endpoint does not paginate — it returns the full set in one response.
   */
  async getPaymentGateways(): Promise<WcPaymentGateway[]> {
    const response = await this.request<WcPaymentGateway[]>('/payment_gateways');
    return response.data;
  }

  /**
   * Fetches all WooCommerce shipping zones (not including the "Rest of the World" zone 0
   * unless it has been explicitly configured).
   */
  async getShippingZones(): Promise<WcShippingZone[]> {
    const response = await this.request<WcShippingZone[]>('/shipping/zones');
    return response.data;
  }

  async getShippingZoneLocations(zoneId: number): Promise<WcShippingZoneLocation[]> {
    const response = await this.request<WcShippingZoneLocation[]>(
      `/shipping/zones/${zoneId}/locations`,
    );
    return response.data;
  }

  async getShippingMethodsForZone(zoneId: number): Promise<WcShippingMethod[]> {
    const response = await this.request<WcShippingMethod[]>(
      `/shipping/zones/${zoneId}/methods`,
    );
    return response.data;
  }

  /**
   * Fetches zones + their locations + their methods in parallel (bounded concurrency).
   * Includes a synthetic "Rest of the World" zone (id=0) which the /shipping/zones
   * endpoint does not return by default.
   */
  async getAllShippingDetail(): Promise<ShippingZoneWithDetail[]> {
    const zones = await this.getShippingZones();
    // Add the default "Locations not covered by your other zones" zone (id=0).
    const zonesWithDefault: WcShippingZone[] = [
      ...zones,
      { id: 0, name: 'Locations not covered by your other zones', order: 999 },
    ];

    const limit = await this.getConcurrencyLimit();
    const details = await Promise.all(
      zonesWithDefault.map((zone) =>
        limit(async () => {
          const [locations, methods] = await Promise.all([
            zone.id === 0
              ? Promise.resolve([] as WcShippingZoneLocation[])
              : this.getShippingZoneLocations(zone.id).catch(() => [] as WcShippingZoneLocation[]),
            this.getShippingMethodsForZone(zone.id).catch(() => [] as WcShippingMethod[]),
          ]);
          return { zone, locations, methods } satisfies ShippingZoneWithDetail;
        }),
      ),
    );

    // Drop the synthetic "Rest of World" zone if it has no methods configured.
    return details.filter((d) => d.zone.id !== 0 || d.methods.length > 0);
  }

  /**
   * Fetches the WooCommerce "General" settings group (store address, currency, tax, etc.).
   * Returns only keys with non-empty values to keep the serialized document compact.
   */
  async getStoreSettings(): Promise<WcSetting[]> {
    const response = await this.request<WcSetting[]>('/settings/general');
    return response.data;
  }

  private async mapProduct(wc: WcProduct): Promise<Product> {
    let variants: Product['variants'] = [];

    if (wc.type === 'variable' && wc.variations.length > 0) {
      try {
        const response = await this.request<WcVariation[]>(
          `/products/${wc.id}/variations?per_page=100`,
        );
        variants = response.data.map((v) => ({
          id: String(v.id),
          name: v.attributes.map((a) => `${a.name}: ${a.option}`).join(', '),
          sku: v.sku ?? '',
          price: parseFloat(v.price) || 0,
          regularPrice: v.regular_price ? parseFloat(v.regular_price) : undefined,
          salePrice: v.sale_price ? parseFloat(v.sale_price) : undefined,
          stockStatus: mapStockStatus(v.stock_status),
          stockQuantity: v.stock_quantity,
          attributes: Object.fromEntries(v.attributes.map((a) => [a.name, a.option])),
        }));
      } catch {
        // If variations fail to fetch, continue without them
      }
    }

    const attributes: Record<string, string | string[]> = {};
    for (const attr of wc.attributes) {
      attributes[attr.name] = attr.options.length === 1 ? (attr.options[0] as string) : attr.options;
    }

    return {
      id: String(wc.id),
      sourceId: String(wc.id),
      name: wc.name,
      slug: wc.slug,
      type: mapProductType(wc.type),
      description: stripHtml(wc.description),
      shortDescription: stripHtml(wc.short_description),
      sku: wc.sku ?? '',
      price: parseFloat(wc.price) || 0,
      regularPrice: wc.regular_price ? parseFloat(wc.regular_price) : undefined,
      salePrice: wc.sale_price ? parseFloat(wc.sale_price) : undefined,
      priceHtml: wc.price_html ?? '',
      onSale: wc.on_sale,
      stockStatus: mapStockStatus(wc.stock_status),
      stockQuantity: wc.stock_quantity,
      categories: wc.categories.map((c) => ({
        id: String(c.id),
        name: c.name,
        slug: c.slug,
      })),
      images: wc.images.map((img) => ({
        id: String(img.id),
        url: img.src,
        alt: img.alt ?? '',
      })),
      variants,
      attributes,
      weight: wc.weight ?? '',
      dimensions: {
        length: wc.dimensions?.length ?? '',
        width: wc.dimensions?.width ?? '',
        height: wc.dimensions?.height ?? '',
      },
      metadata: {},
      sourceUrl: wc.permalink,
      updatedAt: wc.date_modified,
    };
  }

  private async request<T>(
    path: string,
    retries: number = MAX_RETRIES,
  ): Promise<{ data: T; headers: Record<string, string> }> {
    return this.doRequest<T>(`${this.baseUrl}${path}`, true, retries);
  }

  /**
   * Fetches a WordPress core REST API endpoint (wp/v2 namespace).
   * No auth header is sent — published content (pages, posts) is public.
   */
  private async requestWp<T>(
    path: string,
    retries: number = MAX_RETRIES,
  ): Promise<{ data: T; headers: Record<string, string> }> {
    return this.doRequest<T>(`${this.wpBaseUrl}${path}`, false, retries);
  }

  private async doRequest<T>(
    url: string,
    includeAuth: boolean,
    retries: number,
  ): Promise<{ data: T; headers: Record<string, string> }> {
    await this.throttle();

    const requestHeaders: Record<string, string> = {};
    if (includeAuth) {
      requestHeaders.Authorization = this.authHeader;
    }

    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const response = await fetch(url, {
          method: 'GET',
          headers: requestHeaders,
        });

        if (!response.ok) {
          const body = await response.text();
          throw new WooCommerceApiError(
            `WooCommerce API error: ${response.status} ${response.statusText} — ${body}`,
            response.status,
          );
        }

        const data = (await response.json()) as T;
        const headers: Record<string, string> = {};
        response.headers.forEach((value, key) => {
          headers[key.toLowerCase()] = value;
        });

        return { data, headers };
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        if (error instanceof WooCommerceApiError && error.status >= 400 && error.status < 500) {
          throw error;
        }

        if (attempt < retries) {
          const delay = BASE_DELAY_MS * Math.pow(2, attempt);
          await sleep(delay);
        }
      }
    }

    throw lastError ?? new Error('WooCommerce request failed');
  }

  private async throttle(): Promise<void> {
    const now = Date.now();
    const elapsed = now - this.lastRequestTime;
    if (elapsed < this.minRequestInterval) {
      await sleep(this.minRequestInterval - elapsed);
    }
    this.lastRequestTime = Date.now();
  }
}

export class WooCommerceApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'WooCommerceApiError';
  }
}

function mapStockStatus(status: string): 'in_stock' | 'out_of_stock' | 'on_backorder' {
  switch (status) {
    case 'instock':
      return 'in_stock';
    case 'outofstock':
      return 'out_of_stock';
    case 'onbackorder':
      return 'on_backorder';
    default:
      return 'in_stock';
  }
}

function mapProductType(type: string): 'simple' | 'variable' | 'grouped' | 'external' {
  switch (type) {
    case 'simple':
    case 'variable':
    case 'grouped':
    case 'external':
      return type;
    default:
      return 'simple';
  }
}

function mapCategory(wc: WcCategory): Category {
  return {
    id: String(wc.id),
    name: wc.name,
    slug: wc.slug,
    parentId: wc.parent ? String(wc.parent) : null,
    description: stripHtml(wc.description),
    count: wc.count,
  };
}

function mapOrder(wc: WcOrder): Order {
  const subtotal =
    wc.subtotal != null
      ? parseFloat(wc.subtotal)
      : wc.line_items.reduce((sum, item) => sum + parseFloat(String(item.price)) * item.quantity, 0);

  return {
    id: String(wc.id),
    sourceId: String(wc.id),
    orderNumber: wc.number,
    // Pass the raw WC status through verbatim. Custom statuses
    // (send-for-engravi, dispatched, …) are translated to display labels
    // downstream in formatStatus() using the per-tenant label map; we no
    // longer clobber unknowns to 'pending' (which lied to paid customers).
    status: wc.status,
    total: parseFloat(wc.total) || 0,
    subtotal,
    tax: parseFloat(wc.total_tax) || 0,
    taxLines: (wc.tax_lines ?? [])
      .map((t) => ({
        label: t.label ?? 'Tax',
        ratePercent: typeof t.rate_percent === 'number' ? t.rate_percent : null,
        amount: parseFloat(String(t.tax_total ?? '0')) || 0,
      }))
      // Drop zero-amount tax lines WC sometimes returns for inactive rates.
      .filter((t) => t.amount > 0),
    shipping: parseFloat(wc.shipping_total) || 0,
    discount: parseFloat(wc.discount_total) || 0,
    currency: wc.currency ?? 'INR',
    paymentMethod: wc.payment_method_title ?? '',
    customerEmail: wc.billing?.email ?? '',
    customerName: [wc.billing?.first_name, wc.billing?.last_name].filter(Boolean).join(' '),
    billingAddress: wc.billing ? mapAddress(wc.billing) : undefined,
    shippingAddress: wc.shipping ? mapAddress(wc.shipping) : undefined,
    lineItems: wc.line_items.map((item) => ({
      id: String(item.id),
      productId: String(item.product_id),
      name: item.name,
      quantity: item.quantity,
      price: parseFloat(String(item.price)) || 0,
      total: parseFloat(item.total) || 0,
      sku: item.sku ?? '',
      image: item.image?.src,
      options: mapLineItemOptions(item.meta_data),
    })),
    dateCreated: wc.date_created,
    dateModified: wc.date_modified,
    datePaid: wc.date_paid ?? null,
    metadata: {},
  };
}

/**
 * Pull customer-visible add-on selections off a WC line item's meta_data —
 * the product-addons plugin stores them with a `display_key`/`display_value`
 * (e.g. "Free Personalized Engraving" → "ANIRUDDHA KABRA"). Skips internal
 * meta (underscore-prefixed keys) and ones flagged hidden in the label, and
 * caps the count so a misconfigured product can't flood the card.
 */
function mapLineItemOptions(
  meta: WcLineItem['meta_data'],
): Array<{ label: string; value: string }> {
  if (!meta) return [];
  const options: Array<{ label: string; value: string }> = [];
  for (const m of meta) {
    const label = typeof m.display_key === 'string' ? m.display_key.trim() : '';
    const value =
      m.display_value == null ? '' : String(m.display_value).replace(/<[^>]*>/g, '').trim();
    if (!label || !value) continue;
    if (label.startsWith('_') || /\[?hidden\]?/i.test(label)) continue;
    options.push({ label, value });
    if (options.length >= 6) break;
  }
  return options;
}

function mapAddress(wc: WcAddress): Order['billingAddress'] {
  return {
    firstName: wc.first_name ?? '',
    lastName: wc.last_name ?? '',
    company: wc.company ?? '',
    address1: wc.address_1 ?? '',
    address2: wc.address_2 ?? '',
    city: wc.city ?? '',
    state: wc.state ?? '',
    postcode: wc.postcode ?? '',
    country: wc.country ?? '',
    phone: wc.phone ?? '',
  };
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
