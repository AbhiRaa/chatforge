import type { Category } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { KnowledgeService } from '../knowledge/knowledge.service.js';
import { hashContent } from './sync.service.js';
import {
  WooCommerceAdapter,
  type WooCommerceConfig,
  type WpPage,
  type WcPaymentGateway,
  type WcSetting,
  type ShippingZoneWithDetail,
} from './woocommerce.adapter.js';

export interface ContentSyncResult {
  created: number;
  updated: number;
  deleted: number;
  skipped: number;
}

type ContentDocType = 'FAQ' | 'POLICY' | 'CUSTOM';

interface ContentSyncDocument {
  sourceId: string;
  title: string;
  content: string;
  type: ContentDocType;
  sourceUrl?: string;
  source: string;
}

/**
 * Pulls non-product knowledge (WP pages, payment gateways, shipping zones, store
 * settings, product categories) from WooCommerce/WordPress and ingests it into
 * the tenant's knowledge base so the chatbot can answer policy/FAQ questions.
 *
 * Distinct source-ID prefixes let this service diff its own documents without
 * colliding with product-sync docs (whose sourceId is the raw WC product id):
 *   - wp_page_{id}
 *   - wc_payment_gateways   (singleton)
 *   - wc_shipping           (singleton)
 *   - wc_settings           (singleton)
 *   - wc_category_{id}      (weekly cadence)
 */
export class ContentSyncService {
  private readonly knowledgeService: KnowledgeService;

  constructor() {
    this.knowledgeService = new KnowledgeService();
  }

  /**
   * Daily cadence: pulls WordPress pages, payment gateways, shipping zones, and
   * general store settings. These change rarely so once a day is plenty.
   */
  async syncDaily(tenantId: string, config: WooCommerceConfig): Promise<ContentSyncResult> {
    const adapter = new WooCommerceAdapter(config);

    const [pages, gateways, shipping, settings] = await Promise.all([
      adapter.getPages(),
      adapter.getPaymentGateways(),
      adapter.getAllShippingDetail(),
      adapter.getStoreSettings(),
    ]);

    const documents: ContentSyncDocument[] = [];

    for (const page of pages) {
      const doc = pageToDocument(page);
      if (doc) {
        documents.push(doc);
      }
    }

    const gatewaysDoc = gatewaysToDocument(gateways);
    if (gatewaysDoc) {
      documents.push(gatewaysDoc);
    }

    const shippingDoc = shippingToDocument(shipping);
    if (shippingDoc) {
      documents.push(shippingDoc);
    }

    const settingsDoc = settingsToDocument(settings);
    if (settingsDoc) {
      documents.push(settingsDoc);
    }

    return this.upsertDocuments(tenantId, documents, [
      { startsWith: 'wp_page_' },
      { equals: 'wc_payment_gateways' },
      { equals: 'wc_shipping' },
      { equals: 'wc_settings' },
    ]);
  }

  /**
   * Weekly cadence: product categories with non-empty descriptions. Categories
   * almost never change, so weekly keeps re-embedding costs near zero.
   */
  async syncWeekly(tenantId: string, config: WooCommerceConfig): Promise<ContentSyncResult> {
    const adapter = new WooCommerceAdapter(config);
    const categories = await adapter.getCategories();

    const documents: ContentSyncDocument[] = [];
    for (const category of categories) {
      const doc = categoryToDocument(category);
      if (doc) {
        documents.push(doc);
      }
    }

    return this.upsertDocuments(tenantId, documents, [{ startsWith: 'wc_category_' }]);
  }

  /**
   * Diffs `documents` against existing knowledge_documents whose sourceId matches
   * one of `sourceIdMatchers`. Identical `contentHash`es skip re-embedding.
   *
   * The matcher list is how we scope "which existing docs belong to this sync"
   * without clobbering product-sync docs or unrelated manual uploads.
   */
  private async upsertDocuments(
    tenantId: string,
    documents: ContentSyncDocument[],
    sourceIdMatchers: Array<{ startsWith?: string; equals?: string }>,
  ): Promise<ContentSyncResult> {
    const db = getDatabase();

    const existingDocs = await db.knowledgeDocument.findMany({
      where: {
        tenantId,
        OR: sourceIdMatchers.map((m) =>
          m.startsWith ? { sourceId: { startsWith: m.startsWith } } : { sourceId: m.equals },
        ),
      },
      select: { id: true, sourceId: true, metadata: true },
    });

    const existingBySourceId = new Map(
      existingDocs
        .filter((d): d is typeof d & { sourceId: string } => d.sourceId !== null)
        .map((d) => [d.sourceId, d] as const),
    );

    const seen = new Set<string>();
    let created = 0;
    let updated = 0;
    let deleted = 0;
    let skipped = 0;

    for (const doc of documents) {
      seen.add(doc.sourceId);
      const contentHash = hashContent(doc.content);
      const existing = existingBySourceId.get(doc.sourceId);

      if (!existing) {
        await this.knowledgeService.ingest(tenantId, {
          title: doc.title,
          content: doc.content,
          type: doc.type,
          sourceId: doc.sourceId,
          sourceUrl: doc.sourceUrl,
          metadata: { contentHash, contentSyncSource: doc.source },
        });
        created++;
        continue;
      }

      const existingHash = (existing.metadata as Record<string, unknown> | null)?.['contentHash'];
      if (existingHash === contentHash) {
        skipped++;
        continue;
      }

      await this.knowledgeService.deleteDocument(tenantId, existing.id);
      await this.knowledgeService.ingest(tenantId, {
        title: doc.title,
        content: doc.content,
        type: doc.type,
        sourceId: doc.sourceId,
        sourceUrl: doc.sourceUrl,
        metadata: { contentHash, contentSyncSource: doc.source },
      });
      updated++;
    }

    for (const existing of existingBySourceId.values()) {
      if (!seen.has(existing.sourceId)) {
        await this.knowledgeService.deleteDocument(tenantId, existing.id);
        deleted++;
      }
    }

    return { created, updated, deleted, skipped };
  }
}

// ---------- document builders ----------

function pageToDocument(page: WpPage): ContentSyncDocument | null {
  const title = decodeHtmlEntities(page.title?.rendered ?? '').trim();
  const body = stripHtml(page.content?.rendered ?? '');

  // WooCommerce auto-generates shortcode-only pages (cart, checkout, my-account,
  // shop). Strip them of HTML and you get an empty body. Still index them so the
  // LLM knows the page exists (e.g., "where can I track my order?"), but with a
  // placeholder line so the chunker has something to embed.
  const effectiveBody = body.length > 0 ? body : '(WooCommerce auto-generated page — no custom content)';

  const content = [
    `Page: ${title}`,
    page.link ? `URL: ${page.link}` : '',
    '',
    effectiveBody,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    sourceId: `wp_page_${page.id}`,
    title: title || `Page ${page.id}`,
    content,
    type: inferPageDocType(page.slug),
    sourceUrl: page.link,
    source: 'wp_page',
  };
}

function gatewaysToDocument(gateways: WcPaymentGateway[]): ContentSyncDocument | null {
  const enabled = gateways.filter((g) => g.enabled);
  if (enabled.length === 0) {
    return null;
  }

  const lines: string[] = [
    'Payment Methods',
    '',
    'The following payment methods are currently accepted at checkout:',
    '',
  ];

  for (const gateway of enabled) {
    const title = gateway.title || gateway.method_title || gateway.id;
    lines.push(`- ${title}`);
    const description = stripHtml(gateway.description ?? gateway.method_description ?? '');
    if (description) {
      lines.push(`  ${description}`);
    }
  }

  // Also list disabled ones at the bottom as context so the LLM can politely
  // explain "X is not currently available" if a customer asks.
  const disabled = gateways.filter((g) => !g.enabled);
  if (disabled.length > 0) {
    lines.push('');
    lines.push('Not currently available:');
    for (const gateway of disabled) {
      const title = gateway.title || gateway.method_title || gateway.id;
      lines.push(`- ${title}`);
    }
  }

  return {
    sourceId: 'wc_payment_gateways',
    title: 'Payment Methods',
    content: lines.join('\n'),
    type: 'FAQ',
    source: 'wc_payment_gateways',
  };
}

function shippingToDocument(zones: ShippingZoneWithDetail[]): ContentSyncDocument | null {
  if (zones.length === 0) {
    return null;
  }

  const lines: string[] = ['Shipping Zones and Methods', ''];

  for (const { zone, locations, methods } of zones) {
    lines.push(`Zone: ${zone.name}`);

    if (locations.length > 0) {
      const countries = locations.filter((l) => l.type === 'country').map((l) => l.code);
      const states = locations.filter((l) => l.type === 'state').map((l) => l.code);
      const postcodes = locations.filter((l) => l.type === 'postcode').map((l) => l.code);
      if (countries.length > 0) lines.push(`  Countries: ${countries.join(', ')}`);
      if (states.length > 0) lines.push(`  States/Regions: ${states.join(', ')}`);
      if (postcodes.length > 0) lines.push(`  Postcodes: ${postcodes.join(', ')}`);
    }

    const enabledMethods = methods.filter((m) => m.enabled);
    if (enabledMethods.length === 0) {
      lines.push('  (no active shipping methods)');
    } else {
      lines.push('  Shipping methods:');
      for (const method of enabledMethods) {
        const title = method.title || method.method_title;
        const cost = method.settings?.['cost']?.value;
        const minAmount = method.settings?.['min_amount']?.value;
        const parts: string[] = [`    - ${title}`];
        if (cost != null && cost !== '') parts.push(`cost: ${String(cost)}`);
        if (minAmount != null && minAmount !== '') parts.push(`min order: ${String(minAmount)}`);
        lines.push(parts.join(' — '));
      }
    }
    lines.push('');
  }

  return {
    sourceId: 'wc_shipping',
    title: 'Shipping Policy',
    content: lines.join('\n').trimEnd(),
    type: 'POLICY',
    source: 'wc_shipping',
  };
}

function settingsToDocument(settings: WcSetting[]): ContentSyncDocument | null {
  // Keep only interesting general settings — a lot of the /settings/general
  // payload is UI hints (color pickers, layout options) that add noise.
  const keep = new Set([
    'woocommerce_store_address',
    'woocommerce_store_address_2',
    'woocommerce_store_city',
    'woocommerce_default_country',
    'woocommerce_store_postcode',
    'woocommerce_currency',
    'woocommerce_currency_pos',
    'woocommerce_price_thousand_sep',
    'woocommerce_price_decimal_sep',
    'woocommerce_price_num_decimals',
    'woocommerce_allowed_countries',
    'woocommerce_ship_to_countries',
    'woocommerce_calc_taxes',
  ]);

  const relevant = settings.filter((s) => keep.has(s.id));
  if (relevant.length === 0) {
    return null;
  }

  const lines: string[] = ['Store Information', ''];
  for (const setting of relevant) {
    const label = setting.label || setting.id;
    const value = setting.value;
    if (value == null || value === '') continue;
    lines.push(`${label}: ${String(value)}`);
  }

  if (lines.length <= 2) {
    return null;
  }

  return {
    sourceId: 'wc_settings',
    title: 'Store Information',
    content: lines.join('\n'),
    type: 'CUSTOM',
    source: 'wc_settings',
  };
}

function categoryToDocument(category: Category): ContentSyncDocument | null {
  const description = (category.description ?? '').trim();
  if (!description) {
    return null;
  }

  const content = [
    `Category: ${category.name}`,
    `Slug: ${category.slug}`,
    category.count != null ? `Products: ${category.count}` : '',
    '',
    description,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    sourceId: `wc_category_${category.id}`,
    title: `Category: ${category.name}`,
    content,
    type: 'CUSTOM',
    source: 'wc_category',
  };
}

// ---------- helpers ----------

/**
 * Maps a WP page slug to a DocumentType so downstream filters (e.g., "show me
 * all FAQs") remain meaningful. Falls back to CUSTOM when unsure.
 */
function inferPageDocType(slug: string): ContentDocType {
  const s = slug.toLowerCase();
  if (/(^|-)faq(s|-|$)/.test(s)) return 'FAQ';
  if (
    /(policy|policies|privacy|terms|refund|return|shipping|cancel|warranty|disclaimer|legal|conditions)/.test(
      s,
    )
  ) {
    return 'POLICY';
  }
  return 'CUSTOM';
}

function stripHtml(html: string): string {
  const noTags = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]*>/g, ' ');

  return decodeHtmlEntities(noTags)
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#0?39;/g, "'")
    .replace(/&#8217;/g, "\u2019")
    .replace(/&#8216;/g, "\u2018")
    .replace(/&#8220;/g, "\u201C")
    .replace(/&#8221;/g, "\u201D")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(parseInt(num, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}
